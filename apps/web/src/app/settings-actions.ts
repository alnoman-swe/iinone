"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { send } from "@/lib/api";
import type { ActionResult } from "@/lib/action-result";
import { STEPS } from "@iinone/core/dunning";
import { TABLES } from "@iinone/core/manday/tables";
import { parseBands } from "@iinone/core/manday/resolve";
import type { SchemeId } from "@iinone/core/manday/types";

/**
 * Configuration forms, posting to /api/settings. Each returns an ActionResult
 * for `SettingsForm`: a refusal comes back as `{ error }` beside the button,
 * a success as `{ saved }`, which the form turns into a toast.
 */

type Prev = ActionResult | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string, fallback = 0) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? n : fallback;
};

/** Settings reach almost every screen, so a change invalidates the whole tree. */
const done = (r: { data: unknown } | { error: string }): ActionResult => {
  if ("error" in r) return { error: r.error };
  revalidatePath("/", "layout");
  return { saved: new Date().toISOString() };
};

export async function saveIdentity(_: Prev, formData: FormData): Promise<ActionResult> {
  const keys = ["legalName", "tradingName", "address", "country", "website", "email", "phone", "taxRegNo", "companyRegNo", "accreditationBody", "accreditationNo", "timeZone"];
  return done(await send("PUT", "/settings/identity", Object.fromEntries(keys.map((k) => [k, str(formData, k)]))));
}

export async function saveBilling(_: Prev, formData: FormData): Promise<ActionResult> {
  const offsets = STEPS.map((s, i) => num(formData, `offset_${i}`, s.offsetDays));
  if (offsets.some((o, i) => i > 0 && o <= offsets[i - 1]))
    return { error: "Each reminder must be sent later than the one before it." };
  return done(
    await send("PUT", "/settings/billing", {
      baseCurrency: str(formData, "baseCurrency").toUpperCase(),
      invoicePrefix: str(formData, "invoicePrefix"),
      paymentTermsDays: num(formData, "paymentTermsDays", 30),
      remitTo: str(formData, "remitTo"),
      offsets,
    }),
  );
}

export async function saveWorkflow(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(
    await send("PUT", "/settings/workflow", {
      majorNcDays: num(formData, "majorNcDays", 60),
      minorNcDays: num(formData, "minorNcDays", 90),
      proposalValidDays: num(formData, "proposalValidDays", 60),
      notifyStaff: formData.get("notifyStaff") === "on",
      witnessIntervalMonths: num(formData, "witnessIntervalMonths", 36),
      evaluationIntervalMonths: num(formData, "evaluationIntervalMonths", 12),
    }),
  );
}

export async function saveFees(_: Prev, formData: FormData): Promise<ActionResult> {
  const keys = ["dayRate", "travelDayRate", "travelDaysPerVisit", "expensesPerVisit", "annualFee", "applicationFee", "certificateFee", "annualIncreasePercent"];
  return done(await send("PUT", "/settings/fees", Object.fromEntries(keys.map((k) => [k, num(formData, k)]))));
}

/**
 * The table is edited in place, one input per band (`band:<upTo>`); a blank
 * input drops that band. Matching the published baseline clears the override,
 * and matching what is already stored resends the stored text untouched, so
 * saving only the justification never withdraws a sign-off.
 */
export async function saveSchemeBands(_: Prev, formData: FormData): Promise<ActionResult> {
  const scheme = str(formData, "scheme") as SchemeId;
  const base = TABLES[scheme];
  if (!base) return { error: "Unknown scheme." };

  const bands = [...formData.keys()]
    .filter((k) => k.startsWith("band:") && str(formData, k) !== "")
    .map((k) => ({ upTo: Number(k.slice(5)), days: Number(str(formData, k)) }))
    .sort((a, b) => a.upTo - b.upTo);
  if (bands.some((b) => !(b.days > 0))) return { error: "Every band needs a duration above zero, or leave it blank to remove it." };

  const current = str(formData, "current");
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const bandOverrides = same(bands, base.bands) ? "" : same(bands, parseBands(current)) ? current : JSON.stringify(bands);

  return done(await send("PUT", `/settings/schemes/${scheme}`, { bandOverrides, notes: str(formData, "notes") }));
}

export async function signOffTable(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(await send("POST", `/settings/schemes/${str(formData, "scheme")}/sign-off`, { controlledCopy: str(formData, "controlledCopy") }));
}

export async function revokeSignOff(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(await send("DELETE", `/settings/schemes/${str(formData, "scheme")}/sign-off`));
}

const person = (formData: FormData) => ({
  name: str(formData, "name"),
  email: str(formData, "email"),
  roles: formData.getAll("roles").map(String),
  organizationId: str(formData, "organizationId"),
  timeZone: str(formData, "timeZone"),
  competences: formData.getAll("competences").map(String),
});

export async function createUser(_: Prev, formData: FormData): Promise<ActionResult> {
  const r = await send<{ id: string }>("POST", "/settings/people", person(formData));
  if ("error" in r) return { error: r.error };
  revalidatePath("/", "layout");
  redirect(`/settings/people/${r.data.id}`);
}

export async function resendInvite(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(await send("POST", `/settings/people/${str(formData, "id")}/invite`));
}

export async function updateUser(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(await send("PUT", `/settings/people/${str(formData, "id")}`, person(formData)));
}

export async function deleteUser(_: Prev, formData: FormData): Promise<ActionResult> {
  const r = await send("DELETE", `/settings/people/${str(formData, "id")}`);
  if ("error" in r) return { error: r.error };
  revalidatePath("/", "layout");
  redirect("/settings/people");
}

export async function addDeclaration(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(
    await send("POST", `/settings/people/${str(formData, "userId")}/declarations`, {
      organizationId: str(formData, "organizationId"),
      reason: str(formData, "reason"),
      detail: str(formData, "detail"),
      expiresAt: str(formData, "expiresAt"),
    }),
  );
}

export async function removeDeclaration(_: Prev, formData: FormData): Promise<ActionResult> {
  return done(await send("DELETE", `/settings/declarations/${str(formData, "id")}`));
}
