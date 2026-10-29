"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { currentBodyId, prisma } from "@/lib/db";
import { sendAuthLink } from "@/lib/auth-server";
import { log } from "@/lib/audit-log";
import { ROLES, type Role } from "@iinone/core/domain";
import { deleteBlockedBy } from "@/lib/settings-access";
import { requireSettingsAdmin, requireTableSignOff } from "@/lib/settings-server";
import { validateBands } from "@iinone/core/manday/resolve";
import { TABLES } from "@iinone/core/manday/tables";
import { STEPS } from "@/lib/dunning";
import { isValidZone } from "@/lib/timezone";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** A zone, or the fallback. Blank is allowed where blank means "inherit". */
const zoneOr = (f: FormData, k: string, fallback: string) => {
  const zone = str(f, k);
  if (!zone) return fallback;
  if (!isValidZone(zone)) throw new Error(`${zone} is not a timezone this system knows.`);
  return zone;
};
const num = (f: FormData, k: string, fallback = 0) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? n : fallback;
};

/** Settings reach almost every screen, so a change invalidates the whole tree. */
function refresh() {
  revalidatePath("/", "layout");
}

const saveBody = async (data: Record<string, unknown>) =>
  prisma.certificationBody.update({ where: { id: await currentBodyId() }, data });

/** The composite key a per-body duration table row is addressed by. */
const tableKey = async (scheme: string) => ({ bodyId_scheme: { bodyId: await currentBodyId(), scheme } });

export async function saveIdentity(formData: FormData) {
  await requireSettingsAdmin();

  await saveBody({
    legalName: str(formData, "legalName"),
    tradingName: str(formData, "tradingName"),
    address: str(formData, "address"),
    country: str(formData, "country"),
    website: str(formData, "website"),
    email: str(formData, "email"),
    phone: str(formData, "phone"),
    taxRegNo: str(formData, "taxRegNo"),
    companyRegNo: str(formData, "companyRegNo"),
    accreditationBody: str(formData, "accreditationBody"),
    accreditationNo: str(formData, "accreditationNo"),
    // An unknown zone would make every office hour and every diary entry read
    // as UTC without saying so, so it is refused rather than silently coerced.
    timeZone: zoneOr(formData, "timeZone", "UTC"),
  });

  await log(null, "Certification body details changed");
  refresh();
}

export async function saveBilling(formData: FormData) {
  await requireSettingsAdmin();

  // Terms of zero would make every invoice overdue the moment it is issued.
  const terms = Math.max(1, Math.round(num(formData, "paymentTermsDays", 30)));

  const offsets = STEPS.map((s, i) => Math.round(num(formData, `offset_${i}`, s.offsetDays)));
  const ascending = offsets.every((o, i) => i === 0 || o > offsets[i - 1]);

  await saveBody({
    baseCurrency: str(formData, "baseCurrency").toUpperCase() || "USD",
    invoicePrefix: str(formData, "invoicePrefix"),
    paymentTermsDays: terms,
    remitTo: str(formData, "remitTo"),
    // Out-of-order offsets would let a final demand precede its own reminder.
    dunningOffsets: ascending ? JSON.stringify(offsets) : "",
  });

  await log(null, "Billing settings changed", "", "", `Terms ${terms} days`);
  refresh();
}

export async function saveFees(formData: FormData) {
  await requireSettingsAdmin();

  const rate = num(formData, "dayRate");
  if (rate <= 0) throw new Error("An audit day rate is required.");

  await saveBody({
    dayRate: rate,
    travelDayRate: num(formData, "travelDayRate"),
    travelDaysPerVisit: num(formData, "travelDaysPerVisit"),
    expensesPerVisit: num(formData, "expensesPerVisit"),
    annualFee: num(formData, "annualFee"),
    applicationFee: num(formData, "applicationFee"),
    certificateFee: num(formData, "certificateFee"),
    annualIncreasePercent: num(formData, "annualIncreasePercent"),
  });

  await log(null, "Fee book changed", "", "", `Day rate ${rate}`);
  refresh();
}

/* ---------------------------------------------------------------- schemes */

function assertScheme(scheme: string) {
  if (!(scheme in TABLES)) throw new Error("Unknown scheme.");
}

export async function saveSchemeBands(formData: FormData) {
  await requireTableSignOff();

  const scheme = str(formData, "scheme");
  assertScheme(scheme);

  const raw = str(formData, "bandOverrides");
  if (raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("The band table is not valid JSON.");
    }
    if (!validateBands(parsed))
      throw new Error(
        "Bands must ascend by employee count and carry a positive duration.",
      );
  }

  /**
   * Changing the numbers invalidates the sign-off: what was checked against the
   * controlled copy is no longer what the calculation uses.
   */
  const existing = await prisma.schemeTableConfig.findFirst({ where: { scheme } });
  const changed = (existing?.bandOverrides ?? "") !== raw;

  const data = {
    bandOverrides: raw,
    notes: str(formData, "notes"),
    ...(changed ? { verifiedAt: null, verifiedById: null, controlledCopy: "" } : {}),
  };
  await prisma.schemeTableConfig.upsert({ where: await tableKey(scheme), create: { scheme, ...data }, update: data });

  await log(
    null,
    changed ? "Duration table changed, sign-off withdrawn" : "Duration table notes changed",
    "",
    "",
    scheme,
  );
  refresh();
  redirect("/settings/schemes");
}

export async function signOffTable(formData: FormData) {
  const actor = await requireTableSignOff();

  const scheme = str(formData, "scheme");
  assertScheme(scheme);

  const controlledCopy = str(formData, "controlledCopy");
  if (!controlledCopy)
    throw new Error("Record which controlled copy of the standard was checked.");

  const data = { verifiedById: actor.id, verifiedAt: new Date(), controlledCopy };
  await prisma.schemeTableConfig.upsert({
    where: await tableKey(scheme),
    create: { scheme, ...data },
    update: data,
  });

  await log(null, "Duration table verified", "", "", `${scheme} against ${controlledCopy}`);
  refresh();
}

export async function revokeSignOff(formData: FormData) {
  await requireTableSignOff();

  const scheme = str(formData, "scheme");
  assertScheme(scheme);

  await prisma.schemeTableConfig.update({
    where: await tableKey(scheme),
    data: { verifiedById: null, verifiedAt: null, controlledCopy: "" },
  });

  await log(null, "Duration table sign-off withdrawn", "", "", scheme);
  refresh();
}

/* ----------------------------------------------------------------- people */

const rolesFrom = (formData: FormData): Role[] =>
  formData.getAll("roles").map(String).filter((r): r is Role => r in ROLES);

/**
 * A CLIENT user without an organisation can see nothing, and a staff user with
 * one would be scoped to a client they do not belong to. Both are silent
 * failures, so the scoping is derived from the roles rather than trusted.
 */
function scopeFor(roles: Role[], organizationId: string) {
  return roles.includes("CLIENT") && organizationId ? organizationId : null;
}

export async function createUser(formData: FormData) {
  const actor = await requireSettingsAdmin();

  const name = str(formData, "name");
  const email = str(formData, "email").toLowerCase();
  const roles = rolesFrom(formData);

  if (!name || !email) throw new Error("A name and an email address are required.");
  if (roles.length === 0) throw new Error("Give the person at least one role.");
  if (roles.includes("CLIENT") && !str(formData, "organizationId"))
    throw new Error("A client user must be scoped to an organisation.");

  const user = await prisma.user.create({
    data: {
      name,
      email,
      roles: roles.join(","),
      organizationId: scopeFor(roles, str(formData, "organizationId")),
      timeZone: zoneOr(formData, "timeZone", ""),
    },
  });

  // The invite is how they get a password; the outbox holds the link if no
  // transport is configured, and the person's page shows it until claimed.
  await sendAuthLink(user.id, "INVITE", actor.bodyId);
  await log(null, "User invited", "", "", `${name} <${email}>`);
  refresh();
  redirect(`/settings/people/${user.id}`);
}

export async function resendInvite(formData: FormData) {
  const actor = await requireSettingsAdmin();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: str(formData, "id") } });
  await sendAuthLink(user.id, user.passwordHash ? "RESET" : "INVITE", actor.bodyId);
  await log(null, user.passwordHash ? "Password reset sent" : "Invite resent", "", "", user.email);
  refresh();
}

export async function updateUser(formData: FormData) {
  await requireSettingsAdmin();

  const id = str(formData, "id");
  const roles = rolesFrom(formData);
  if (roles.includes("CLIENT") && !str(formData, "organizationId"))
    throw new Error("A client user must be scoped to an organisation.");

  const user = await prisma.user.update({
    where: { id },
    data: {
      name: str(formData, "name"),
      email: str(formData, "email").toLowerCase(),
      roles: roles.join(","),
      organizationId: scopeFor(roles, str(formData, "organizationId")),
    },
  });

  await log(null, "User updated", "", "", `${user.name}: ${roles.join(", ") || "no roles"}`);
  refresh();
}

export async function deleteUser(formData: FormData) {
  await requireSettingsAdmin();

  const id = str(formData, "id");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id },
    include: {
      _count: { select: { ownedCycles: true, teamRoles: true, reviews: true, approvedAprs: true } },
    },
  });

  const blocked = deleteBlockedBy(user._count);
  if (blocked) throw new Error(blocked);

  await prisma.user.delete({ where: { id } });
  await log(null, "User deleted", "", "", `${user.name} <${user.email}>`);
  refresh();
  redirect("/settings/people");
}

export async function addDeclaration(formData: FormData) {
  await requireSettingsAdmin();

  const userId = str(formData, "userId");
  const organizationId = str(formData, "organizationId");
  const reason = str(formData, "reason");
  if (!organizationId || !reason) throw new Error("Choose a client and a reason.");

  const expires = str(formData, "expiresAt");
  const data = {
    reason,
    detail: str(formData, "detail"),
    expiresAt: expires ? new Date(expires) : null,
  };

  await prisma.impartialityDeclaration.upsert({
    where: { userId_organizationId: { userId, organizationId } },
    create: { userId, organizationId, ...data },
    update: data,
  });

  await log(null, "Impartiality declared", "", "", `${reason} (ISO 17021-1 §5.2.2)`);
  refresh();
}

export async function removeDeclaration(formData: FormData) {
  await requireSettingsAdmin();

  await prisma.impartialityDeclaration.delete({ where: { id: str(formData, "id") } });
  await log(null, "Impartiality declaration removed");
  refresh();
}
