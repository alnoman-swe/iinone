/**
 * Where the tenant lives on every model, as a relation path down to a
 * `bodyId`. `null` marks a model the scoped client must never touch — those
 * are read through `rawPrisma` only. Pure, so the map is testable against the
 * schema without a database; the I/O half is `db.ts`.
 */
export const SCOPE = {
  CertificationBody: ["id"],
  User: ["bodyId"],
  Organization: ["bodyId"],
  CertificationCycle: ["bodyId"],
  PipelineStage: ["bodyId"],
  FormTemplate: ["bodyId"],
  SchemeTableConfig: ["bodyId"],
  BookingLink: ["bodyId"],
  Appointment: ["bodyId"],
  AuditLog: ["bodyId"],
  EmailMessage: ["bodyId"],
  Invoice: ["bodyId"],
  Certificate: ["bodyId"],
  Site: ["organization", "bodyId"],
  ImpartialityDeclaration: ["user", "bodyId"],
  FormRecord: ["cycle", "bodyId"],
  Apr: ["cycle", "bodyId"],
  Proposal: ["cycle", "bodyId"],
  AuditEvent: ["cycle", "bodyId"],
  Review: ["cycle", "bodyId"],
  Risk: ["cycle", "bodyId"],
  Document: ["cycle", "bodyId"],
  ClientFile: ["cycle", "bodyId"],
  AuditTeamMember: ["auditEvent", "cycle", "bodyId"],
  AuditDay: ["auditEvent", "cycle", "bodyId"],
  AuditReminder: ["cycle", "bodyId"],
  Finding: ["auditEvent", "cycle", "bodyId"],
  InvoiceLine: ["invoice", "bodyId"],
  Payment: ["invoice", "bodyId"],
  PaymentIntent: ["invoice", "bodyId"],
  Reminder: ["invoice", "bodyId"],
  Case: ["bodyId"],
  Earning: ["bodyId"],
  IafAllocation: ["user", "bodyId"],
  CompetenceRecord: ["user", "bodyId"],
  Session: null,
  AuthToken: null,
} as const satisfies Record<string, readonly string[] | null>;

export type ScopedModel = keyof typeof SCOPE;

/** The predicate that confines one model to one tenant. */
export function tenantWhere(model: string, bodyId: string): Record<string, unknown> {
  const path = SCOPE[model as ScopedModel];
  if (!path) throw new Error(`${model} is not tenant-scoped; use rawPrisma.`);
  return path.reduceRight<Record<string, unknown>>(
    (inner, key, i) => ({ [key]: i === path.length - 1 ? bodyId : inner }),
    {},
  );
}

const WHERE_OPS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
  "count",
  "aggregate",
  "groupBy",
]);

const ownsBodyId = (model: string) => SCOPE[model as ScopedModel]?.[0] === "bodyId";

const withBodyId = (model: string, data: Record<string, unknown>, bodyId: string) =>
  ownsBodyId(model) ? { ...data, bodyId } : data;

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Rewrites one query's args so it can only see or write the tenant's rows. */
export function scopeArgs(
  model: string,
  operation: string,
  args: Record<string, any>,
  bodyId: string,
): Record<string, any> {
  const pred = tenantWhere(model, bodyId);
  const out: Record<string, any> = { ...args };
  if (WHERE_OPS.has(operation)) {
    const w = args.where ?? {};
    const and = Array.isArray(w.AND) ? w.AND : w.AND ? [w.AND] : [];
    out.where = { ...w, AND: [...and, pred] };
  }
  if (operation === "create") out.data = withBodyId(model, args.data ?? {}, bodyId);
  if (operation === "upsert") out.create = withBodyId(model, args.create ?? {}, bodyId);
  if (operation === "createMany" || operation === "createManyAndReturn") {
    const rows = Array.isArray(args.data) ? args.data : [args.data];
    out.data = rows.map((r: Record<string, unknown>) => withBodyId(model, r, bodyId));
  }
  return out;
}
