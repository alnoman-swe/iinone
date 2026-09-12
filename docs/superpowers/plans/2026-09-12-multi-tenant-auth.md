# Multi-tenant Auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the cookie actor-switcher with real signup/login, and make every existing flow run inside a per-certification-body tenant.

**Architecture:** `bodyId` on root models; a Prisma client extension in `src/lib/db.ts` injects the tenant predicate on every query so ~250 call sites stay unchanged. Tenant comes from the session cookie, or from `withBody()` (AsyncLocalStorage) on public token/slug routes. Password auth with stdlib `scrypt`, DB-backed sessions, one token table for invites and resets.

**Tech Stack:** Next.js 16 App Router (server actions, `cookies()`), Prisma 7 + better-sqlite3, `node:crypto`, `node:async_hooks`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-09-12-multi-tenant-auth-design.md`

## Global Constraints

- No new npm dependencies.
- `bodyId String @default("")` (TS-optional; runtime-injected on create). Rows without it are invisible, never leaked.
- Scoped `prisma` throws when no tenant can be resolved. `rawPrisma` only in: `session.ts`, `auth-actions.ts`, `db.ts`, public route resolvers, webhook route, seed, tests.
- `User.email` globally unique. `BookingLink.slug`, `Appointment.token`, `PaymentIntent.token` stay globally unique.
- Demo password for every seeded user: `password`.
- Run `npx tsc --noEmit` and `npm test` before every commit.
- Read `node_modules/next/dist/docs/01-app/02-guides/authentication.md` before writing session code.

---

### Task 1: Schema — tenancy columns and auth tables

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: CertificationBody becomes a real tenant**

Replace `id String @id @default("cb")` with:

```prisma
  id   String @id @default(cuid())
  slug String @unique
```

and add the back-relations at the bottom of the model:

```prisma
  users         User[]
  organizations Organization[]
  cycles        CertificationCycle[]
  stages        PipelineStage[]
  templates     FormTemplate[]
  tables        SchemeTableConfig[]
  bookingLinks  BookingLink[]
  appointments  Appointment[]
  auditLogs     AuditLog[]
  emails        EmailMessage[]
  invoices      Invoice[]
  certificates  Certificate[]
```

- [ ] **Step 2: Add `bodyId` to the twelve root models**

To each of `User`, `Organization`, `CertificationCycle`, `PipelineStage`, `FormTemplate`, `SchemeTableConfig`, `BookingLink`, `Appointment`, `AuditLog`, `EmailMessage`, `Invoice`, `Certificate` add:

```prisma
  /// Tenant. Injected by the scoped client in src/lib/db.ts; never set by hand.
  bodyId String @default("")
  body   CertificationBody @relation(fields: [bodyId], references: [id])
```

- [ ] **Step 3: Per-body uniques**

- `CertificationCycle`: `reference String @unique` → `reference String` + `@@unique([bodyId, reference])`
- `FormTemplate`: `key String @unique` → `key String` + `@@unique([bodyId, key])`
- `SchemeTableConfig`: `scheme String @id` → `id String @id @default(cuid())` + `scheme String` + `@@unique([bodyId, scheme])`
- `Invoice`: `number String? @unique` → `number String?` + `@@unique([bodyId, number])`
- `Certificate`: `number String @unique` → `number String` + `@@unique([bodyId, number])`

- [ ] **Step 4: Auth fields and tables**

On `User` add `passwordHash String?` and relations `sessions Session[]`, `authTokens AuthToken[]`. Append:

```prisma
model Session {
  id        String   @id @default(cuid())
  /// sha256 of the cookie value. A DB read cannot mint a cookie.
  tokenHash String   @unique
  userId    String
  expiresAt DateTime
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

/// Single-use link: an invite to set a first password, or a reset.
model AuthToken {
  id        String    @id @default(cuid())
  tokenHash String    @unique
  userId    String
  kind      String // INVITE | RESET
  expiresAt DateTime
  usedAt    DateTime?
  createdAt DateTime  @default(now())
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
}
```

- [ ] **Step 5: Push and generate**

Run: `rm -f prisma/dev.db && npx prisma db push && npx prisma generate`
Expected: no errors. (`npx tsc --noEmit` will now fail in a handful of places — `where: { key }`, `where: { scheme }`, `id: "cb"` — fixed in Task 5. Do not commit until Task 5.)

---

### Task 2: Tenant predicate (pure) + scoped client

**Files:**
- Create: `src/lib/tenant.ts`, `src/lib/tenant.test.ts`
- Modify: `src/lib/db.ts`

**Interfaces:**
- Produces: `SCOPE: Record<ModelName, string[] | null>`, `tenantWhere(model, bodyId)`, `scopeArgs(model, operation, args, bodyId)`; from db.ts: `prisma` (scoped), `rawPrisma`, `withBody(bodyId, fn)`, `currentBodyId()`.

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/tenant.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCOPE, scopeArgs, tenantWhere } from "./tenant.ts";

test("every model in the schema is scoped or explicitly exempt", () => {
  const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
  const models = [...schema.matchAll(/^model (\w+)/gm)].map((m) => m[1]);
  for (const m of models) assert.ok(m in SCOPE, `${m} missing from SCOPE`);
});

test("predicates: root, two-hop child, body itself", () => {
  assert.deepEqual(tenantWhere("Organization", "b1"), { bodyId: "b1" });
  assert.deepEqual(tenantWhere("Finding", "b1"), { auditEvent: { cycle: { bodyId: "b1" } } });
  assert.deepEqual(tenantWhere("CertificationBody", "b1"), { id: "b1" });
});

test("scopeArgs merges into where and injects bodyId on create", () => {
  assert.deepEqual(scopeArgs("Finding", "findUnique", { where: { id: "f1" } }, "b1"), {
    where: { id: "f1", AND: [{ auditEvent: { cycle: { bodyId: "b1" } } }] },
  });
  assert.deepEqual(scopeArgs("Organization", "create", { data: { name: "x" } }, "b1"), {
    data: { name: "x", bodyId: "b1" },
  });
  assert.deepEqual(scopeArgs("Organization", "createMany", { data: [{ name: "x" }] }, "b1"), {
    data: [{ name: "x", bodyId: "b1" }],
  });
  assert.deepEqual(
    scopeArgs("Organization", "upsert", { where: { id: "o" }, create: { name: "x" }, update: {} }, "b1"),
    { where: { id: "o", AND: [{ bodyId: "b1" }] }, create: { name: "x", bodyId: "b1" }, update: {} },
  );
  assert.throws(() => scopeArgs("Session", "findMany", {}, "b1"), /not tenant-scoped/);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test --experimental-strip-types src/lib/tenant.test.ts`
Expected: FAIL, cannot find module `./tenant.ts`.

- [ ] **Step 3: Implement `src/lib/tenant.ts`**

```ts
/**
 * Where the tenant lives on every model, as a relation path down to a
 * `bodyId`. `null` marks a model the scoped client must never touch — those
 * are read through `rawPrisma` only. Pure, so the map itself is testable
 * against the schema without a database.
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
  AuditTeamMember: ["auditEvent", "cycle", "bodyId"],
  Finding: ["auditEvent", "cycle", "bodyId"],
  InvoiceLine: ["invoice", "bodyId"],
  Payment: ["invoice", "bodyId"],
  PaymentIntent: ["invoice", "bodyId"],
  Reminder: ["invoice", "bodyId"],
  Session: null,
  AuthToken: null,
} as const satisfies Record<string, readonly string[] | null>;

export type ScopedModel = keyof typeof SCOPE;

export function tenantWhere(model: string, bodyId: string): Record<string, unknown> {
  const path = SCOPE[model as ScopedModel];
  if (!path) throw new Error(`${model} is not tenant-scoped; use rawPrisma.`);
  return path.reduceRight<Record<string, unknown>>((inner, key, i) => (i === path.length - 1 ? { [key]: bodyId } : { [key]: inner }), {});
}

const READ_WRITE_WHERE = new Set([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
  "update", "updateMany", "updateManyAndReturn", "delete", "deleteMany", "upsert",
  "count", "aggregate", "groupBy",
]);

const withBodyId = (model: string, data: Record<string, unknown>, bodyId: string) =>
  SCOPE[model as ScopedModel]?.[0] === "bodyId" ? { ...data, bodyId } : data;

/** Rewrites one query's args so it can only see or write the tenant's rows. */
export function scopeArgs(model: string, operation: string, args: Record<string, any>, bodyId: string) {
  const pred = tenantWhere(model, bodyId);
  const out: Record<string, any> = { ...args };
  if (READ_WRITE_WHERE.has(operation)) {
    const w = args.where ?? {};
    const and = Array.isArray(w.AND) ? w.AND : w.AND ? [w.AND] : [];
    out.where = { ...w, AND: [...and, pred] };
  }
  if (operation === "create" || operation === "upsert") {
    const key = operation === "create" ? "data" : "create";
    out[key] = withBodyId(model, args[key] ?? {}, bodyId);
  }
  if (operation === "createMany" || operation === "createManyAndReturn") {
    const rows = Array.isArray(args.data) ? args.data : [args.data];
    out.data = rows.map((r: Record<string, unknown>) => withBodyId(model, r, bodyId));
  }
  return out;
}
```

- [ ] **Step 4: Run tests**

Run: `node --test --experimental-strip-types src/lib/tenant.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Rewrite `src/lib/db.ts`**

```ts
import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import { scopeArgs } from "./tenant.ts";

const url = process.env.DATABASE_URL ?? "file:./prisma/dev.db";

const g = globalThis as unknown as { prisma?: PrismaClient };
/** Unscoped. Only for auth, public token resolvers, webhooks, the seed. */
export const rawPrisma = g.prisma ?? new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
if (process.env.NODE_ENV !== "production") g.prisma = rawPrisma;

/**
 * Tenant resolution, in order: an explicit `withBody()` scope (public routes
 * that found the body from a slug or token), else the session cookie. Nothing
 * else — a missing tenant throws rather than widening the query.
 */
const scope = new AsyncLocalStorage<string>();
export const withBody = <T>(bodyId: string, fn: () => Promise<T>) => scope.run(bodyId, fn);

/** Set by session.ts so db.ts does not import next/headers (the seed and tests load it). */
let fromSession: () => Promise<string | null> = async () => null;
export const setSessionResolver = (f: typeof fromSession) => (fromSession = f);

export async function currentBodyId(): Promise<string> {
  const id = scope.getStore() ?? (await fromSession());
  if (!id) throw new Error("No tenant: not signed in and not inside withBody().");
  return id;
}

/**
 * Every query through this client is confined to the current tenant. The
 * ~250 call sites in the app do not know tenancy exists.
 *
 * ponytail: unchecked FK ids posted from a form (ownerId, userId on a team
 * assignment) are not validated across tenants here; every such action reads
 * the row through this client first, which is where they fail.
 */
export const prisma = rawPrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const bodyId = await currentBodyId();
        return query(scopeArgs(model, operation, args as Record<string, any>, bodyId) as typeof args);
      },
    },
  },
});
```

- [ ] **Step 6: Typecheck db.ts alone**

Run: `npx tsc --noEmit 2>&1 | grep "lib/db.ts"`
Expected: no lines. (Other files still error until Task 5.)

- [ ] **Step 7: Commit (with Task 1)**

Only after Task 5 makes tsc green. Skip committing here.

---

### Task 3: Password and token primitives (pure)

**Files:**
- Create: `src/lib/auth.ts`, `src/lib/auth.test.ts`

**Interfaces:**
- Produces: `hashPassword(pw): Promise<string>`, `verifyPassword(pw, hash): Promise<boolean>`, `mintToken(): { token, hash }`, `hashToken(token): string`, `tokenExpiry(kind): Date`, `isLive(row)`, `MIN_PASSWORD = 8`.

- [ ] **Step 1: Failing test**

```ts
// src/lib/auth.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, hashToken, isLive, mintToken, tokenExpiry, verifyPassword } from "./auth.ts";

test("password round trip", async () => {
  const h = await hashPassword("correct horse");
  assert.ok(await verifyPassword("correct horse", h));
  assert.equal(await verifyPassword("wrong", h), false);
  assert.equal(await verifyPassword("anything", null), false);
});

test("tokens are opaque and hash deterministically", () => {
  const { token, hash } = mintToken();
  assert.equal(hashToken(token), hash);
  assert.notEqual(mintToken().token, token);
});

test("expiry", () => {
  const now = new Date("2026-09-12T00:00:00Z");
  assert.equal(isLive({ expiresAt: tokenExpiry("INVITE", now), usedAt: null }, now), true);
  assert.equal(isLive({ expiresAt: now, usedAt: null }, now), false);
  assert.equal(isLive({ expiresAt: tokenExpiry("RESET", now), usedAt: now }, now), false);
});
```

- [ ] **Step 2: Run, expect failure** — `node --test --experimental-strip-types src/lib/auth.test.ts`

- [ ] **Step 3: Implement**

```ts
// src/lib/auth.ts
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD = 8;
const KEYLEN = 64;

const derive = (pw: string, salt: string) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, KEYLEN, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(pw, salt)).toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hex] = stored.split(":");
  const expected = Buffer.from(hex, "hex");
  const actual = await derive(pw, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function mintToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const TTL_MS = { SESSION: 30 * 864e5, INVITE: 7 * 864e5, RESET: 36e5 } as const;
export const tokenExpiry = (kind: keyof typeof TTL_MS, now = new Date()) =>
  new Date(now.getTime() + TTL_MS[kind]);

export const isLive = (t: { expiresAt: Date; usedAt: Date | null }, now = new Date()) =>
  t.usedAt === null && t.expiresAt.getTime() > now.getTime();
```

- [ ] **Step 4: Run, expect PASS.** Commit deferred to Task 5.

---

### Task 4: Sessions replace the actor cookie

**Files:**
- Modify: `src/lib/session.ts`
- Delete: `src/components/ActorSwitcher.tsx`
- Modify: `src/app/actions.ts` (remove `switchActor`), `src/app/(app)/layout.tsx`, `src/app/(portal)/layout.tsx`

**Interfaces:**
- Produces: `currentActor(): Promise<Actor>` (redirects to `/login` when signed out), `Actor.bodyId: string`, `sessionActor(): Promise<Actor | null>` (no redirect), `startSession(userId)`, `endSession()`.

- [ ] **Step 1: Rewrite `src/lib/session.ts`**

```ts
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { rawPrisma, setSessionResolver } from "@/lib/db";
import { parseRoles, type Role } from "@/lib/domain";
import { hashToken, mintToken, tokenExpiry } from "@/lib/auth";

export type Actor = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  bodyId: string;
  organizationId: string | null;
  timeZone: string;
  activitySeenAt: Date | null;
};

const COOKIE = "session";

/** The signed-in person, or null. Memoised per request. */
export const sessionActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await rawPrisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!s || s.expiresAt < new Date()) return null;
  const u = s.user;
  return {
    id: u.id, name: u.name, email: u.email, roles: parseRoles(u.roles), bodyId: u.bodyId,
    organizationId: u.organizationId, timeZone: u.timeZone, activitySeenAt: u.activitySeenAt,
  };
});

setSessionResolver(async () => (await sessionActor())?.bodyId ?? null);

/** Every screen and action behind the front door starts here. */
export async function currentActor(): Promise<Actor> {
  const actor = await sessionActor();
  if (actor) return actor;
  const path = (await headers()).get("x-invoke-path") ?? "";
  redirect(`/login${path ? `?next=${encodeURIComponent(path)}` : ""}`);
}

export async function startSession(userId: string) {
  const { token, hash } = mintToken();
  await rawPrisma.session.create({ data: { tokenHash: hash, userId, expiresAt: tokenExpiry("SESSION") } });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production",
    expires: tokenExpiry("SESSION"),
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await rawPrisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(COOKIE);
}
```

Note: `x-invoke-path` may not exist in Next 16; if the docs (`01-getting-started/16-proxy.md`) show no such header, drop the `next` param entirely — a plain `redirect("/login")` is fine for the MVP.

- [ ] **Step 2: Remove the switcher**

- Delete `src/components/ActorSwitcher.tsx`.
- In `src/app/actions.ts` delete `switchActor` and its now-unused `cookies` import if nothing else uses it.
- In `src/app/(app)/layout.tsx`: drop `listActors`, `ActorSwitcher`, `SPINE_SELECT`, `actorList`; replace both `<ActorSwitcher …/>` with a sign-out form:

```tsx
<form action={logout}>
  <button className="btn btn-sm btn-quiet w-full" type="submit">Sign out</button>
</form>
```

(`logout` comes from `@/app/auth-actions`, Task 6 — create that file with only `logout` now so the layout compiles:)

```ts
"use server";
import { redirect } from "next/navigation";
import { endSession } from "@/lib/session";
export async function logout() { await endSession(); redirect("/login"); }
```

Replace the "Prototype — no authentication…" paragraph with just "Durations require verification against controlled copies of the IAF mandatory documents."

- [ ] **Step 3: Typecheck** — `npx tsc --noEmit 2>&1 | grep -v "where: {\|\"cb\"" | head`. Fix anything referencing the removed exports. Commit deferred to Task 5.

---

### Task 5: Singleton and unique-key call sites; body bootstrap; seed

**Files:**
- Modify: `src/lib/settings-server.ts`, `src/lib/timezone-server.ts`, `src/app/settings-actions.ts`, `src/app/actions.ts`, `src/app/(app)/cycles/[id]/documents/[key]/page.tsx`, `src/app/(app)/forms/[key]/page.tsx`, `src/app/(portal)/portal/[cycleId]/application/page.tsx`, `src/app/(app)/settings/schemes/[scheme]/page.tsx`, `src/lib/audit-log.ts`
- Create: `src/lib/bootstrap-server.ts`
- Modify: `prisma/seed.ts`

- [ ] **Step 1: Body row lookups**

- `settings-server.ts:48` → `export const getBody = () => prisma.certificationBody.findFirstOrThrow();` (the extension injects `id`). Line 93 `getIssuer` → `issuerOf(await getBody())`.
- `timezone-server.ts:23` → `prisma.certificationBody.findFirst({ select: { timeZone: true } })`.
- `settings-actions.ts:36` → `prisma.certificationBody.update({ where: { id: await currentBodyId() }, data })` (import `currentBodyId` from `@/lib/db`).

- [ ] **Step 2: FormTemplate by key** — everywhere `findUnique({ where: { key } })` / `findUniqueOrThrow({ where: { key } })` becomes `findFirst` / `findFirstOrThrow` with the same where. For `update({ where: { key } })` in `actions.ts` (`saveTemplate` ~362, `archiveTemplate` ~420) use:

```ts
where: { bodyId_key: { bodyId: await currentBodyId(), key } }
```

- [ ] **Step 3: SchemeTableConfig by scheme** — `settings-actions.ts:135,143,168,184` and `settings/schemes/[scheme]/page.tsx:27`: `findUnique({ where: { scheme } })` → `findFirst`; `upsert({ where: { scheme } })` → `upsert({ where: { bodyId_scheme: { bodyId: await currentBodyId(), scheme } } })`; `update({ where: { scheme } })` → same composite key. Check `src/lib/manday/resolve.ts` still typechecks (it only reads `scheme` off rows).

- [ ] **Step 4: `bootstrapBody`**

```ts
// src/lib/bootstrap-server.ts
import { withBody, prisma } from "@/lib/db";
import { DEFAULT_STAGES } from "@/lib/pipeline";
import { APPLICATION_FORM, AUDIT_REPORT_FORM } from "@/lib/forms";

/** Everything a fresh certification body needs before its first lead. Shared by signup and the seed. */
export const bootstrapBody = (bodyId: string) =>
  withBody(bodyId, async () => {
    await prisma.pipelineStage.createMany({ data: DEFAULT_STAGES.map((s) => ({ ...s })) });
    for (const t of [
      { key: "application", name: "Application for Certification", category: "SALES",
        intro: "Completed by the client. Drives the audit duration calculation, so the size figures are verified at review.",
        schema: APPLICATION_FORM },
      { key: "audit-report", name: "Audit Report", category: "AUDIT",
        intro: "Written by the team leader after each audit and read by the certification decision maker.",
        schema: AUDIT_REPORT_FORM },
    ])
      await prisma.formTemplate.create({ data: { ...t, version: t.schema.version, schema: JSON.stringify(t.schema) } });
  });
```

(If `DEFAULT_STAGES` items are readonly tuples, spread each into a fresh object as shown.)

- [ ] **Step 5: Seed**

In `prisma/seed.ts`:
- `import { prisma, rawPrisma, withBody } from "../src/lib/db.ts"; import { bootstrapBody } from "../src/lib/bootstrap-server.ts"; import { hashPassword } from "../src/lib/auth.ts";`
- `reset()`: use `rawPrisma` for every `deleteMany`, and add `session`, `authToken` first.
- Delete `seedTemplates()` and the `DEFAULT_STAGES.map(...)` block. Replace with: create the body via `rawPrisma.certificationBody.create({ data: { slug: "grs", ...existing fields minus id } })`, then `await bootstrapBody(body.id)`, then read stages back with `prisma.pipelineStage.findMany()` inside the scope.
- Wrap the rest of `main()` after the body create in `await withBody(body.id, async () => { … })`.
- Every `prisma.user.create` gets `passwordHash: await hashPassword("password")` — compute `const PW = await hashPassword("password")` once and reuse.
- `schemeTableConfig.create` rows: unchanged (id is now generated).
- Line ~984 nested `auditLogs: { create: {...} }` → add `bodyId: body.id` inside that nested create (nested creates are not injected).

- [ ] **Step 6: Typecheck, test, seed, commit**

Run: `npx tsc --noEmit && npm test && npm run db`
Expected: green; seed completes.

```bash
git add -A && git commit -m "feat: tenant-scoped prisma client, sessions, per-body bootstrap

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Signup, login, forgot, set-password

**Files:**
- Modify: `src/app/auth-actions.ts`
- Create: `src/app/(auth)/layout.tsx`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/app/(auth)/forgot/page.tsx`, `src/app/(auth)/set-password/[token]/page.tsx`, `src/components/AuthForms.tsx`
- Modify: `src/app/page.tsx` (header + hero links), `src/lib/email/send.ts` (kind `AUTH`, `bodyId` on public paths is injected — nothing to do beyond the kind union)

**Interfaces:**
- Produces: server actions `signup(_prev, fd)`, `login(_prev, fd)`, `logout()`, `forgot(_prev, fd)`, `setPassword(token, _prev, fd)` all returning `Promise<ActionResult>` (except logout); `sendAuthLink(userId, kind, bodyId)` helper (used by Task 7 too).

- [ ] **Step 1: `src/app/auth-actions.ts`**

```ts
"use server";

import { redirect } from "next/navigation";
import { prisma, rawPrisma, withBody } from "@/lib/db";
import { endSession, sessionActor, startSession } from "@/lib/session";
import { hashPassword, hashToken, isLive, MIN_PASSWORD, mintToken, tokenExpiry, verifyPassword } from "@/lib/auth";
import { bootstrapBody } from "@/lib/bootstrap-server";
import { sendEmail } from "@/lib/email/send";
import { appUrl } from "@/lib/routes";
import { ROLES } from "@/lib/domain";
import type { ActionResult } from "@/lib/action-result";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const STAFF_ROLES = Object.keys(ROLES).filter((r) => r !== "CLIENT").join(",");

export async function logout() { await endSession(); redirect("/login"); }

export async function signup(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const bodyName = str(fd, "bodyName"), name = str(fd, "name"), email = str(fd, "email").toLowerCase(), password = String(fd.get("password") ?? "");
  const slug = slugify(str(fd, "slug") || bodyName);
  if (!bodyName || !name || !email.includes("@")) return { error: "Organisation name, your name and an email address are required." };
  if (!slug) return { error: "Choose a URL name using letters and numbers." };
  if (password.length < MIN_PASSWORD) return { error: `Use at least ${MIN_PASSWORD} characters.` };
  if (await rawPrisma.user.findUnique({ where: { email } })) return { error: "That email already has an account. Sign in instead." };
  if (await rawPrisma.certificationBody.findUnique({ where: { slug } })) return { error: "That URL name is taken." };

  const body = await rawPrisma.certificationBody.create({
    data: { slug, tradingName: bodyName, legalName: bodyName, country: str(fd, "country"), baseCurrency: str(fd, "currency") || "USD" },
  });
  const user = await rawPrisma.user.create({
    data: { bodyId: body.id, name, email, roles: STAFF_ROLES, passwordHash: await hashPassword(password) },
  });
  await bootstrapBody(body.id);
  await withBody(body.id, () => prisma.auditLog.create({ data: { actorId: user.id, action: "Certification body created", detail: bodyName } }));
  await startSession(user.id);
  redirect("/work");
}

export async function login(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const email = str(fd, "email").toLowerCase();
  const user = await rawPrisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(String(fd.get("password") ?? ""), user.passwordHash)))
    return { error: "Email or password is incorrect." };
  await startSession(user.id);
  const next = str(fd, "next");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : user.roles.includes("CLIENT") ? "/portal" : "/work");
}

/** Mints a single-use link and puts it in the outbox. Returns the URL so a screen can show it when no transport is configured. */
export async function sendAuthLink(userId: string, kind: "INVITE" | "RESET", bodyId: string) {
  const user = await rawPrisma.user.findUniqueOrThrow({ where: { id: userId } });
  const { token, hash } = mintToken();
  await rawPrisma.authToken.create({ data: { tokenHash: hash, userId, kind, expiresAt: tokenExpiry(kind) } });
  const url = `${appUrl()}/set-password/${token}`;
  const subject = kind === "INVITE" ? "You have been invited to IINONE" : "Reset your IINONE password";
  await withBody(bodyId, () =>
    sendEmail({ to: user.email, kind: "AUTH", message: { subject, bodyHtml: `<p>Hello ${user.name},</p><p><a href="${url}">${kind === "INVITE" ? "Set your password" : "Choose a new password"}</a>. The link works once and expires ${kind === "INVITE" ? "in 7 days" : "in an hour"}.</p>` } }),
  );
  return url;
}

export async function forgot(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const user = await rawPrisma.user.findUnique({ where: { email: str(fd, "email").toLowerCase() } });
  if (user) await sendAuthLink(user.id, "RESET", user.bodyId);
  return { ok: true }; // identical either way: no account enumeration
}

export async function setPassword(token: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const row = await rawPrisma.authToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!row || !isLive(row)) return { error: "This link has expired or was already used. Ask for a new one." };
  const password = String(fd.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Use at least ${MIN_PASSWORD} characters.` };
  await rawPrisma.$transaction([
    rawPrisma.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(password) } }),
    rawPrisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    rawPrisma.session.deleteMany({ where: { userId: row.userId } }),
  ]);
  await startSession(row.userId);
  redirect(row.user.roles.includes("CLIENT") ? "/portal" : "/work");
}

/** Signed-in people have no business on the auth screens. */
export async function bounceIfSignedIn() {
  const a = await sessionActor();
  if (a) redirect(a.roles.includes("CLIENT") ? "/portal" : "/work");
}
```

Add `"AUTH"` to the `kind` union in `src/lib/email/send.ts` `SendArgs`.

- [ ] **Step 2: `src/components/AuthForms.tsx`** (client; one component per form, each `useActionState` + `Callout tone="danger"` on error, matching `ClientForms.tsx` conventions; fields use `label`/`input` classes). Forms: `SignupForm`, `LoginForm({ next })`, `ForgotForm`, `SetPasswordForm({ token })`. Signup fields: bodyName, slug (help text: `iinone.app/<slug>/enquire`), country, currency (select USD/EUR/GBP/BDT), name, email, password. After `forgot` succeeds render "If that address has an account, a reset link is on its way."

- [ ] **Step 3: Pages** — `(auth)/layout.tsx` = the `(pay)` shell (centred, max-w-md, IIN seal on top, links between Sign in / Create an account). Each page calls `await bounceIfSignedIn()` then renders its form. `set-password/[token]` passes `params.token`. Titles via `metadata`.

- [ ] **Step 4: Landing** — in `src/app/page.tsx` `SiteHeader`: replace the "Open the register" link with two: `/login` "Sign in" (`btn btn-sm btn-quiet`) and `/signup` "Get started" (`btn btn-sm`). In `Hero`, "Open the register" → `/signup` "Start your register". Grep `/register` elsewhere in page.tsx and repoint to `/signup`.

- [ ] **Step 5: Manual check** — `npm run dev`; visit `/signup`, create a body, land on `/work` empty; sign out; `/login` as `imran@grs.example` / `password` → `/work` with seeded data; as `anwar@meghnatex.example` → `/portal`. `/forgot` for imran → row appears at `/invoices/outbox` with the link; open it, set a password, land on `/work`.

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: signup, login, password reset"`.

---

### Task 7: Invites from Settings › People and the client record

**Files:**
- Modify: `src/app/settings-actions.ts` (`createUser`), `src/app/(app)/settings/people/page.tsx`, `src/app/(app)/settings/people/[id]/page.tsx`
- Modify: `src/app/client-actions.ts` (add `inviteClientUser`), `src/app/(app)/clients/[id]/page.tsx`
- Create: `src/components/InviteLink.tsx`

- [ ] **Step 1: `createUser`** — after `prisma.user.create`, `const url = await sendAuthLink(user.id, "INVITE", actor.bodyId)` (capture `const actor = await requireSettingsAdmin()`); log `"User invited"`. Add a server action `resendInvite(formData)` (id) that calls `sendAuthLink` again.

- [ ] **Step 2: Pending-invite indicator** — on the person page, if `user.passwordHash === null` render `<Callout tone="warn" title="Invite not yet accepted">` with a `resendInvite` form and an `<InviteLink userId>` — a client component that calls a server action `inviteUrl(userId)` (returns the newest live token's URL by re-minting: simpler — `resendInvite` returns `{ ok: true, saved: url }` and the component shows a copy button with the URL). Keep it to: button "Copy invite link" → action → shows the URL in a read-only input with `navigator.clipboard.writeText`.

- [ ] **Step 3: Client "Invite to portal"** — in `client-actions.ts`:

```ts
export async function inviteClientUser(organizationId: string): Promise<ActionResult> {
  const actor = await currentActor();
  if (!isStaff(actor.roles)) return { error: "Not permitted." };
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
  const email = org.contactEmail.toLowerCase();
  if (!email.includes("@")) return { error: "Add a contact email to the client first." };
  if (await rawPrisma.user.findUnique({ where: { email } })) return { error: "That email already has an account." };
  const user = await prisma.user.create({ data: { name: org.contactName || org.name, email, roles: "CLIENT", organizationId } });
  const url = await sendAuthLink(user.id, "INVITE", actor.bodyId);
  await log(null, "Client invited to portal", "", "", `${user.name} <${email}>`);
  return { ok: true, saved: url };
}
```

On `clients/[id]/page.tsx`, beside the contact details, if no `users` exist for the org show a small form/button "Invite to portal" using the `InviteLink`-style component (reuse it: it takes an `action: () => Promise<ActionResult>`); if a portal user exists show `Tag` "Portal: name".

- [ ] **Step 4: Manual check** — invite a staff member from People; copy the link; open in a private window; set password; land on `/work`. Invite Meghna's contact (delete Anwar first or use a client with no user) → link → `/portal`.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: staff and client invites"`.

---

### Task 8: Public routes under `/[body]/`

**Files:**
- Move: `src/app/(public)/enquire/**` → `src/app/(public)/[body]/enquire/**`; `src/app/(public)/book/[slug]` → `src/app/(public)/[body]/book/[slug]`; `src/app/(public)/appointment/[token]` → `src/app/(public)/[body]/appointment/[token]`; `src/app/(pay)/pay/[token]` → `src/app/(pay)/[body]/pay/[token]`
- Modify: `src/app/(public)/layout.tsx` → `src/app/(public)/[body]/layout.tsx`; `src/app/(pay)/layout.tsx` unchanged (no data)
- Create: `src/lib/public-server.ts`
- Modify: `src/lib/routes.ts`, `src/lib/routes.test.ts`, `src/app/booking-actions.ts`, `src/app/invoice-actions.ts:584+`, `src/app/(app)/appointments/page.tsx`, `src/app/api/webhooks/[provider]/route.ts`

- [ ] **Step 1: Resolver**

```ts
// src/lib/public-server.ts
import { notFound } from "next/navigation";
import { rawPrisma } from "@/lib/db";

/** The tenant a public URL belongs to. Anything else on these routes runs inside withBody(body.id). */
export async function bodyBySlug(slug: string) {
  const body = await rawPrisma.certificationBody.findUnique({ where: { slug } });
  if (!body) notFound();
  return body;
}
```

- [ ] **Step 2: routes.ts** — `bookingUrl(body, slug)`, `appointmentUrl(body, token)`, `enquiryUrl(body, source = "")` → `${appUrl()}/${body}/…`; add `payUrl(body, token)`. Update `routes.test.ts` accordingly. Update callers: `appointments/page.tsx` (pass `(await getBody()).slug`), `booking-actions.ts` (`appointmentUrl(bodySlug, token)` — read the slug via `prisma.certificationBody.findFirstOrThrow()` inside the scope), `invoice-actions.ts` `ensureIntent` (replace local `appUrl` with `payUrl(slug, token)`).

- [ ] **Step 3: Layout** — `(public)/[body]/layout.tsx`: `const body = await bodyBySlug((await params).body); const issuer = issuerOf(body);` — `issuerOf` is pure, import from settings-server. Rest unchanged.

- [ ] **Step 4: Pages** — each page: `const body = await bodyBySlug(params.body); return withBody(body.id, async () => { …existing body… })`. Update `PageProps<"/[body]/enquire">` etc. Every internal link (`/book/${slug}`, `/enquire/thanks`) gets the `/${body.slug}` prefix. For token pages (`appointment`, `pay`), after loading the record inside the scope, treat a token that resolves in a different body as `notFound()` — the scoped query already returns null in that case, so the existing "not found" branch covers it.

- [ ] **Step 5: Actions** — `submitEnquiry(body: string, fd)`, `bookSlot(body, slug, …)`, `cancelBooking(body, token, …)`: resolve `bodyBySlug(body)` then wrap the existing function body in `withBody(body.id, async () => …)`; redirects gain the prefix. Forms bind the slug: `submitEnquiry.bind(null, body.slug)`; `BookingFlow` and the appointment page get a `body` prop and bind likewise. `bookSlot`'s portal branch (`requestedCycle`) uses `currentActor()` — keep it; `withBody` and the session agree there.

- [ ] **Step 6: Webhook** — `settleIntent(externalId, amount)` runs with no session. In the route, before calling it: `const intent = await rawPrisma.paymentIntent.findFirst({ where: { externalId: event.externalId }, include: { invoice: { select: { bodyId: true } } } }); if (!intent) return new Response("Unknown intent", { status: 404 });` then wrap the settle + receipt in `withBody(intent.invoice.bodyId, …)`.

- [ ] **Step 7: Verify** — `npx tsc --noEmit && npm test`; `npm run dev`: `/grs/enquire` submits → lead on `/pipeline`; `/grs/book/<slug>` books → `/grs/appointment/<token>`; issue an invoice, copy its pay link from the outbox → `/grs/pay/<token>` renders; `/nope/enquire` → 404.

- [ ] **Step 8: Commit** — `git add -A && git commit -m "feat: body-addressed public routes"`.

---

### Task 9: Cross-tenant integration test

**Files:**
- Create: `src/lib/tenant.integration.test.ts`

- [ ] **Step 1: Write the test** (uses a temp DB: set `DATABASE_URL` before importing db.ts)

```ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "iinone-"));
process.env.DATABASE_URL = `file:${join(dir, "t.db")}`;
execSync("npx prisma db push --skip-generate", { env: process.env, stdio: "ignore" });

const { prisma, rawPrisma, withBody } = await import("./db.ts");

let a: string, b: string, orgB: string;
before(async () => {
  a = (await rawPrisma.certificationBody.create({ data: { slug: "a" } })).id;
  b = (await rawPrisma.certificationBody.create({ data: { slug: "b" } })).id;
  orgB = (await withBody(b, () => prisma.organization.create({ data: { name: "B Co", country: "X" } }))).id;
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("create lands in the active tenant", async () => {
  const row = await rawPrisma.organization.findUniqueOrThrow({ where: { id: orgB } });
  assert.equal(row.bodyId, b);
});

test("a foreign id is invisible and immutable", async () => {
  await withBody(a, async () => {
    assert.equal(await prisma.organization.findUnique({ where: { id: orgB } }), null);
    await assert.rejects(prisma.organization.update({ where: { id: orgB }, data: { name: "pwned" } }));
    assert.equal(await prisma.organization.count(), 0);
  });
  assert.equal((await rawPrisma.organization.findUniqueOrThrow({ where: { id: orgB } })).name, "B Co");
});

test("no tenant throws", async () => {
  await assert.rejects(prisma.organization.findMany(), /No tenant/);
});
```

- [ ] **Step 2: Run** — `node --test --experimental-strip-types src/lib/tenant.integration.test.ts` → PASS. Then `npm test` (the glob picks it up).

- [ ] **Step 3: Commit** — `git add -A && git commit -m "test: cross-tenant isolation"`.

---

### Task 10: README, lint, final pass

- [ ] **Step 1: README** — replace "No auth — the actor switcher…" with: sign up at `/signup`, or use the demo body (`grs`): staff `imran@grs.example` (admin), `sara@grs.example` (sales), `kamal@grs.example` (auditor), `tanvir@grs.example` (technical reviewer), `rashed@grs.example` (decision maker); clients `anwar@meghnatex.example`, `rifat@deltasystems.example`, `shirin@bengalagro.example`; all with password `password`. Public pages: `/grs/enquire`, `/grs/book/<slug>`. Env: `APP_URL`, `RESEND_API_KEY`, `INVOICE_FROM_EMAIL`.
- [ ] **Step 2: Verify** — `npx tsc --noEmit && npm run lint && npm test && npm run build`.
- [ ] **Step 3: Commit** — `git add -A && git commit -m "docs: demo logins and env for the MVP"`.
