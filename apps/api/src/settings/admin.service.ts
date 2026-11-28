import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { parseRoles, ROLES, SCHEME_NAMES, type Role } from "@iinone/core/domain";
import { STEPS } from "@iinone/core/dunning";
import { emptySchema, hasErrors, lintSchema, slug, type FormSchema } from "@iinone/core/forms";
import { computeAudit } from "@iinone/core/manday";
import { validateBands } from "@iinone/core/manday/resolve";
import { TABLES } from "@iinone/core/manday/tables";
import type { AuditInput } from "@iinone/core/manday/types";
import { canEditSettings, canSignOffTables, deleteBlockedBy } from "@iinone/core/settings-access";
import { isValidZone } from "@iinone/core/timezone";
import { refuseOperatorEmail, type Actor } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "./settings.service.js";

/**
 * Configuration: who the body is, what it charges, the duration tables it
 * signs off, the people who work in it, and the form templates it uses.
 * Every change is logged — ISO 17021-1 wants to know who changed the rules,
 * not only who applied them.
 */

/** Duration for a worked example, so a rate change can be seen as money. */
export const SAMPLE_AUDIT: AuditInput = {
  schemes: [{ scheme: "ISO9001" }],
  sites: [{ id: "sample", name: "Sample site", employees: 120, isHeadOffice: true }],
  shifts: { count: 1, identical: true },
  adjustments: [],
  integrated: false,
};

/** A zone, or the fallback. Blank is allowed where blank means "inherit". */
const zoneOr = (zone: string | undefined, fallback: string) => {
  const z = (zone ?? "").trim();
  if (!z) return fallback;
  if (!isValidZone(z)) throw new BadRequestException(`${z} is not a timezone this system knows.`);
  return z;
};

const t = (v: string | undefined) => (v ?? "").trim();

export type PersonInput = { name?: string; email?: string; roles?: string[]; organizationId?: string; timeZone?: string; competences?: string[] };

@Injectable()
export class SettingsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly auth: AuthService,
  ) {}

  private admin(actor: Actor) {
    if (!canEditSettings(actor.roles)) throw new ForbiddenException("Not permitted: certification administrators only.");
    return this.prisma.scoped(actor.bodyId);
  }

  private tables(actor: Actor) {
    if (!canSignOffTables(actor.roles)) throw new ForbiddenException("Not permitted: scheme managers and administrators only.");
    return this.prisma.scoped(actor.bodyId);
  }

  private log(db: ScopedPrisma, actor: Actor, action: string, detail = "") {
    return db.auditLog.create({ data: { cycleId: null, actorId: actor.id, action, detail } });
  }

  private async saveBody(db: ScopedPrisma, data: Record<string, unknown>) {
    const { id } = await db.certificationBody.findFirstOrThrow({ select: { id: true } });
    await db.certificationBody.update({ where: { id }, data });
  }

  body(actor: Actor) {
    return this.settings.body(this.prisma.scoped(actor.bodyId));
  }

  async fees(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [body, tables] = await Promise.all([this.settings.body(db), this.settings.tables(db)]);
    return { body, derivation: computeAudit(SAMPLE_AUDIT, tables), sample: SAMPLE_AUDIT };
  }

  async people(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [users, organizations] = await Promise.all([
      db.user.findMany({
        orderBy: { name: "asc" },
        omit: { passwordHash: false },
        include: { organization: true, _count: { select: { teamRoles: true, reviews: true } } },
      }),
      db.organization.findMany({ orderBy: { name: "asc" } }),
    ]);
    // The hash never leaves this method; the list only needs to know an invite is still open.
    return { users: users.map(({ passwordHash, ...u }) => ({ ...u, active: Boolean(passwordHash) })), organizations };
  }

  async person(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const [user, organizations] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id },
        omit: { passwordHash: false },
        include: {
          declarations: { include: { organization: true }, orderBy: { declaredAt: "desc" } },
          _count: { select: { ownedCycles: true, teamRoles: true, reviews: true, approvedAprs: true, earnings: true } },
        },
      }),
      db.organization.findMany({ orderBy: { name: "asc" } }),
    ]);
    const { passwordHash, ...rest } = user;
    // With no transport the outbox is the only copy of an invite, so hand it
    // over — until an email was actually delivered, when it is nobody else's.
    let pendingLink: string | null = null;
    // The link is a way into the account: only for whoever may administer people.
    if (!passwordHash && canEditSettings(actor.roles)) {
      const last = await db.emailMessage.findFirst({
        where: { kind: "AUTH", to: user.email },
        orderBy: { createdAt: "desc" },
        select: { status: true, bodyHtml: true },
      });
      if (last && last.status !== "SENT") pendingLink = last.bodyHtml.match(/href="([^"]+)"/)?.[1] ?? null;
    }
    return { user: { ...rest, active: Boolean(passwordHash) }, organizations, pendingLink };
  }

  schemes(actor: Actor) {
    return this.prisma.scoped(actor.bodyId).schemeTableConfig.findMany({ include: { verifiedBy: true } });
  }

  scheme(actor: Actor, scheme: string) {
    return this.prisma.scoped(actor.bodyId).schemeTableConfig.findFirst({ where: { scheme }, include: { verifiedBy: true } });
  }

  async templates(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [templates, counts] = await Promise.all([
      db.formTemplate.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
      db.formRecord.groupBy({ by: ["templateKey"], _count: { _all: true } }),
    ]);
    return { templates, used: Object.fromEntries(counts.map((c) => [c.templateKey, c._count._all])) };
  }

  async template(actor: Actor, key: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const [template, inUse] = await Promise.all([
      db.formTemplate.findFirstOrThrow({ where: { key } }),
      db.formRecord.count({ where: { templateKey: key } }),
    ]);
    return { template, inUse };
  }

  async saveIdentity(actor: Actor, f: Record<string, string | undefined>) {
    const db = this.admin(actor);
    await this.saveBody(db, {
      legalName: t(f.legalName),
      tradingName: t(f.tradingName),
      address: t(f.address),
      country: t(f.country),
      website: t(f.website),
      email: t(f.email),
      phone: t(f.phone),
      taxRegNo: t(f.taxRegNo),
      companyRegNo: t(f.companyRegNo),
      accreditationBody: t(f.accreditationBody),
      accreditationNo: t(f.accreditationNo),
      // An unknown zone would make every office hour read as UTC without saying so.
      timeZone: zoneOr(f.timeZone, "UTC"),
    });
    await this.log(db, actor, "Certification body details changed");
  }

  async saveBilling(actor: Actor, f: { baseCurrency?: string; invoicePrefix?: string; paymentTermsDays?: number; remitTo?: string; offsets?: number[] }) {
    const db = this.admin(actor);
    // Terms of zero would make every invoice overdue the moment it is issued.
    const terms = Math.max(1, Math.round(Number.isFinite(f.paymentTermsDays) ? f.paymentTermsDays! : 30));
    const offsets = STEPS.map((s, i) => Math.round(Number.isFinite(f.offsets?.[i]) ? f.offsets![i] : s.offsetDays));
    // Out-of-order offsets would let a final demand precede its own reminder.
    const ascending = offsets.every((o, i) => i === 0 || o > offsets[i - 1]);
    await this.saveBody(db, {
      baseCurrency: t(f.baseCurrency).toUpperCase() || "AUD",
      invoicePrefix: t(f.invoicePrefix),
      paymentTermsDays: terms,
      remitTo: t(f.remitTo),
      dunningOffsets: ascending ? JSON.stringify(offsets) : "",
    });
    await this.log(db, actor, "Billing settings changed", `Terms ${terms} days`);
  }

  /** The journey's clocks and whether colleagues are emailed at a handoff. */
  async saveWorkflow(
    actor: Actor,
    f: { majorNcDays?: number; minorNcDays?: number; proposalValidDays?: number; notifyStaff?: boolean; witnessIntervalMonths?: number; evaluationIntervalMonths?: number },
  ) {
    const db = this.admin(actor);
    // A deadline of zero days is one the client has already missed.
    const days = (n: number | undefined, fallback: number) => Math.min(730, Math.max(1, Math.round(Number.isFinite(n) ? n! : fallback)));
    const data = {
      majorNcDays: days(f.majorNcDays, 60),
      minorNcDays: days(f.minorNcDays, 90),
      proposalValidDays: days(f.proposalValidDays, 60),
      notifyStaff: f.notifyStaff ?? true,
      witnessIntervalMonths: Math.min(60, Math.max(1, Math.round(f.witnessIntervalMonths ?? 36))),
      evaluationIntervalMonths: Math.min(60, Math.max(1, Math.round(f.evaluationIntervalMonths ?? 12))),
    };
    await this.saveBody(db, data);
    await this.log(
      db,
      actor,
      "Workflow settings changed",
      `Major NC ${data.majorNcDays}d, minor ${data.minorNcDays}d, proposal ${data.proposalValidDays}d, handoff emails ${data.notifyStaff ? "on" : "off"}, witness every ${data.witnessIntervalMonths}m, evaluation every ${data.evaluationIntervalMonths}m`,
    );
  }

  async saveFees(actor: Actor, f: Record<string, number | undefined>) {
    const db = this.admin(actor);
    const n = (k: string) => (Number.isFinite(f[k]) ? f[k]! : 0);
    const rate = n("dayRate");
    if (rate <= 0) throw new BadRequestException("An audit day rate is required.");
    await this.saveBody(db, {
      dayRate: rate,
      travelDayRate: n("travelDayRate"),
      travelDaysPerVisit: n("travelDaysPerVisit"),
      expensesPerVisit: n("expensesPerVisit"),
      annualFee: n("annualFee"),
      applicationFee: n("applicationFee"),
      certificateFee: n("certificateFee"),
      annualIncreasePercent: n("annualIncreasePercent"),
    });
    await this.log(db, actor, "Fee book changed", `Day rate ${rate}`);
  }

  private assertScheme(scheme: string) {
    if (!(scheme in TABLES)) throw new BadRequestException("Unknown scheme.");
  }

  async saveBands(actor: Actor, scheme: string, bandOverrides: string, notes: string) {
    const db = this.tables(actor);
    this.assertScheme(scheme);
    const raw = bandOverrides.trim();
    if (raw) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new BadRequestException("The band table is not valid JSON.");
      }
      if (!validateBands(parsed))
        throw new BadRequestException("Bands must ascend by employee count and carry a positive duration.");
    }
    // Changing the numbers invalidates the sign-off: what was checked against
    // the controlled copy is no longer what the calculation uses.
    const existing = await db.schemeTableConfig.findFirst({ where: { scheme } });
    const changed = (existing?.bandOverrides ?? "") !== raw;
    const data = {
      bandOverrides: raw,
      notes: notes.trim(),
      ...(changed ? { verifiedAt: null, verifiedById: null, controlledCopy: "" } : {}),
    };
    if (existing) await db.schemeTableConfig.update({ where: { id: existing.id }, data });
    else await db.schemeTableConfig.create({ data: { scheme, ...data } });
    await this.log(db, actor, changed ? "Duration table changed, sign-off withdrawn" : "Duration table notes changed", scheme);
  }

  async signOff(actor: Actor, scheme: string, controlledCopy: string) {
    const db = this.tables(actor);
    this.assertScheme(scheme);
    if (!controlledCopy.trim()) throw new BadRequestException("Record which controlled copy of the standard was checked.");
    const data = { verifiedById: actor.id, verifiedAt: new Date(), controlledCopy: controlledCopy.trim() };
    const existing = await db.schemeTableConfig.findFirst({ where: { scheme } });
    if (existing) await db.schemeTableConfig.update({ where: { id: existing.id }, data });
    else await db.schemeTableConfig.create({ data: { scheme, ...data } });
    await this.log(db, actor, "Duration table verified", `${scheme} against ${data.controlledCopy}`);
  }

  async revokeSignOff(actor: Actor, scheme: string) {
    const db = this.tables(actor);
    this.assertScheme(scheme);
    const existing = await db.schemeTableConfig.findFirstOrThrow({ where: { scheme } });
    await db.schemeTableConfig.update({ where: { id: existing.id }, data: { verifiedById: null, verifiedAt: null, controlledCopy: "" } });
    await this.log(db, actor, "Duration table sign-off withdrawn", scheme);
  }

  /**
   * A CLIENT without an organisation sees nothing; staff with one would be
   * scoped to a client they do not belong to. Derived from roles, not trusted.
   */
  private async scope(db: ScopedPrisma, roles: Role[], organizationId?: string) {
    if (roles.includes("CLIENT") && !organizationId) throw new BadRequestException("A client user must be scoped to an organisation.");
    if (!roles.includes("CLIENT") || !organizationId) return null;
    await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { id: true } });
    return organizationId;
  }

  private roles(input?: string[]) {
    return parseRoles((input ?? []).filter((r) => r in ROLES).join(","));
  }

  async createUser(actor: Actor, f: PersonInput) {
    const db = this.admin(actor);
    const name = t(f.name);
    const email = t(f.email).toLowerCase();
    const roles = this.roles(f.roles);
    if (!name || !email) throw new BadRequestException("A name and an email address are required.");
    if (roles.length === 0) throw new BadRequestException("Give the person at least one role.");
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } }))
      throw new BadRequestException("That email address already has an account.");
    refuseOperatorEmail(email);
    const user = await db.user.create({
      data: { name, email, roles: roles.join(","), organizationId: await this.scope(db, roles, f.organizationId), timeZone: zoneOr(f.timeZone, ""), competences: (f.competences ?? []).filter((c) => c in SCHEME_NAMES).join(",") },
    });
    // The invite is how they get a password; the outbox holds the link if no transport is configured.
    await this.auth.sendAuthLink(user.id, "INVITE");
    await this.log(db, actor, "User invited", `${name} <${email}>`);
    return { id: user.id };
  }

  async resendInvite(actor: Actor, id: string) {
    const db = this.admin(actor);
    const user = await db.user.findUniqueOrThrow({ where: { id }, omit: { passwordHash: false } });
    const kind = user.passwordHash ? "RESET" : "INVITE";
    await this.auth.sendAuthLink(user.id, kind);
    await this.log(db, actor, user.passwordHash ? "Password reset sent" : "Invite resent", user.email);
  }

  async updateUser(actor: Actor, id: string, f: PersonInput) {
    const db = this.admin(actor);
    const roles = this.roles(f.roles);
    // Left out means unchanged: the person form predates competences.
    const competences = f.competences?.filter((s) => s in SCHEME_NAMES);
    const name = t(f.name);
    const email = t(f.email).toLowerCase();
    if (!name || !email) throw new BadRequestException("A name and an email address are required.");
    // Always one admin left: the last can only be removed by another.
    if (id === actor.id && !roles.includes("ADMIN")) throw new BadRequestException("You cannot remove your own administrator role.");
    const clash = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (clash && clash.id !== id) throw new BadRequestException("That email address already has an account.");
    if (!clash) refuseOperatorEmail(email);
    const before = await db.user.findUniqueOrThrow({ where: { id }, select: { competences: true } });
    const user = await db.user.update({
      where: { id },
      data: {
        name,
        email,
        roles: roles.join(","),
        organizationId: await this.scope(db, roles, f.organizationId),
        competences: competences?.join(","),
      },
    });
    await this.log(db, actor, "User updated", `${user.name}: ${roles.join(", ") || "no roles"}`);
    // Deactivated means signed out now, not when the session happens to lapse.
    if (roles.length === 0) await this.prisma.session.deleteMany({ where: { userId: id } });
    if (competences && competences.join(",") !== before.competences)
      await this.log(db, actor, "Competence updated", `${user.name}: ${competences.map((s) => SCHEME_NAMES[s]).join(", ") || "none"} (ISO 17021-1 §7.1)`);
  }

  async deleteUser(actor: Actor, id: string) {
    const db = this.admin(actor);
    if (id === actor.id) throw new BadRequestException("You cannot delete your own account.");
    const user = await db.user.findUniqueOrThrow({
      where: { id },
      include: { _count: { select: { ownedCycles: true, teamRoles: true, reviews: true, approvedAprs: true, handledCases: true, decidedCases: true, earnings: true } } },
    });
    const blocked = deleteBlockedBy(user._count);
    if (blocked) throw new BadRequestException(blocked);
    await db.user.delete({ where: { id } });
    await this.log(db, actor, "User deleted", `${user.name} <${user.email}>`);
  }

  /** ISO 17021-1 §5.2.2: a declared relationship keeps this person away from that client. */
  async addDeclaration(actor: Actor, f: { userId: string; organizationId: string; reason: string; detail?: string; expiresAt?: string }) {
    const db = this.admin(actor);
    if (!f.organizationId || !t(f.reason)) throw new BadRequestException("Choose a client and a reason.");
    await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: f.userId }, select: { id: true } }),
      db.organization.findUniqueOrThrow({ where: { id: f.organizationId }, select: { id: true } }),
    ]);
    const data = { reason: t(f.reason), detail: t(f.detail), expiresAt: f.expiresAt ? new Date(f.expiresAt) : null };
    await db.impartialityDeclaration.upsert({
      where: { userId_organizationId: { userId: f.userId, organizationId: f.organizationId } },
      create: { userId: f.userId, organizationId: f.organizationId, ...data },
      update: data,
    });
    await this.log(db, actor, "Impartiality declared", `${data.reason} (ISO 17021-1 §5.2.2)`);
  }

  async removeDeclaration(actor: Actor, id: string) {
    const db = this.admin(actor);
    await db.impartialityDeclaration.delete({ where: { id } });
    await this.log(db, actor, "Impartiality declaration removed");
  }

  /** The builder lints as you type; this is the same check at the trust boundary. */
  async saveTemplate(actor: Actor, key: string, schema: FormSchema, name: string) {
    const db = this.tables(actor);
    const issues = lintSchema(schema);
    if (hasErrors(issues)) throw new BadRequestException(issues.filter((i) => i.level === "error").map((i) => i.message).join(" "));
    const { id } = await db.formTemplate.findFirstOrThrow({ where: { key }, select: { id: true } });
    await db.formTemplate.update({ where: { id }, data: { schema: JSON.stringify(schema), name, version: schema.version } });
    await this.log(db, actor, `Template “${name}” published as v${schema.version}`);
  }

  async createTemplate(actor: Actor, name: string, category = "GENERAL") {
    const db = this.tables(actor);
    const clean = name.trim();
    if (!clean) throw new BadRequestException("A template needs a name.");
    const base = slug(clean);
    let key = base;
    for (let n = 2; await db.formTemplate.findFirst({ where: { key }, select: { id: true } }); n += 1) key = `${base}-${n}`;
    await db.formTemplate.create({ data: { key, name: clean, category, schema: JSON.stringify(emptySchema(clean)) } });
    return { key };
  }

  async duplicateTemplate(actor: Actor, key: string) {
    const db = this.tables(actor);
    const source = await db.formTemplate.findFirstOrThrow({ where: { key } });
    const copyKey = `${source.key}-copy`;
    if (await db.formTemplate.findFirst({ where: { key: copyKey }, select: { id: true } }))
      throw new BadRequestException("A copy already exists. Rename it before making another.");
    await db.formTemplate.create({
      data: { key: copyKey, name: `${source.name} (copy)`, category: source.category, intro: source.intro, schema: source.schema },
    });
    return { key: copyKey };
  }

  async archiveTemplate(actor: Actor, key: string) {
    const db = this.tables(actor);
    const inUse = await db.formRecord.count({ where: { templateKey: key } });
    if (inUse > 0) throw new BadRequestException(`${inUse} record(s) already use this template, so it cannot be removed. Archive it instead.`);
    const { id } = await db.formTemplate.findFirstOrThrow({ where: { key }, select: { id: true } });
    await db.formTemplate.update({ where: { id }, data: { archived: true } });
  }
}
