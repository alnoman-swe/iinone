# Settings — Design

## 1. Purpose

Three classes of configuration are currently unreachable from inside the app:

1. **The certification body has no identity.** `Organization` models the
   *client*. Nothing models the CB itself, so an invoice has no issuer, a
   certificate has no accreditation mark, and a proposal has no letterhead.
2. **Money is hardcoded in a page component.** `DEFAULT_FEES` sits in
   `src/app/(app)/cycles/[id]/apr/page.tsx`. Changing a day rate is a code
   change and a deploy.
3. **The IAF duration tables can never be signed off.** All six ship with
   `verified: false`, and `computeScheme` attaches a warning to every derivation
   that touches an unverified table. There is no way in the app to clear that
   warning, so every proposal the system will ever produce carries it.

Settings closes all three, and adds the user administration the app has never
had — today identity is a cookie switcher over rows only the seed script writes.

## 2. Principles carried over from the existing code

- **Pure decisions, separate I/O.** `portal.ts` holds predicates, `portal-server.ts`
  holds the Prisma calls. Settings follows it exactly: `settings-access.ts` and
  `manday/resolve.ts` are pure and unit-tested; the actions do the I/O.
- **Derived, never stored.** A resolved manday table is computed from baseline
  plus overrides on every read, the way `statusOf()` derives invoice status and
  `expiryOf()` derives surveillance dates.
- **Freezing beats locking.** `Apr.derivation` is frozen JSON, so editing a
  table cannot retroactively change an approved APR. This is what makes
  editable tables safe, and it already works.
- **Enforce at the transition, not the checkbox.** Impartiality declarations
  feed `impartialityBlock()`, which already refuses at the guard.

## 3. Data model

Three new models. Nothing existing is renamed or dropped. `AuditLog.cycleId` is
already nullable, so settings changes log as `cycleId: null` with no migration.

### CertificationBody

Exactly one row, `id` fixed to `"cb"`. A singleton table rather than a key/value
store, because every field here is known at design time and typed columns beat
`JSON.parse` on a hot path.

```prisma
model CertificationBody {
  id String @id @default("cb")

  legalName         String @default("")
  tradingName       String @default("")
  address           String @default("")
  country           String @default("")
  website           String @default("")
  email             String @default("")
  phone             String @default("")
  taxRegNo          String @default("")
  companyRegNo      String @default("")
  accreditationBody String @default("")
  accreditationNo   String @default("")
  logoUrl           String @default("")

  /// Billing. Takes over PAYMENT_TERMS_DAYS and the dunning step offsets.
  baseCurrency     String @default("USD")
  invoicePrefix    String @default("INV-")
  paymentTermsDays Int    @default(30)
  remitTo          String @default("")
  /// JSON number[], parallel to dunning STEPS. Blank means use code defaults.
  dunningOffsets   String @default("")

  /// The fee book. Takes over DEFAULT_FEES in the APR page.
  dayRate               Float @default(550)
  travelDayRate         Float @default(275)
  travelDaysPerVisit    Float @default(1)
  expensesPerVisit      Float @default(400)
  annualFee             Float @default(0)
  applicationFee        Float @default(0)
  certificateFee        Float @default(0)
  annualIncreasePercent Float @default(0)

  updatedAt DateTime @updatedAt
}
```

### SchemeTableConfig

One row per scheme that has been signed off or deviated from. Absence means
"baseline, unverified" — the current behaviour, so an empty table changes
nothing.

```prisma
model SchemeTableConfig {
  scheme         String    @id
  verifiedById   String?
  verifiedAt     DateTime?
  /// Which controlled copy was checked, e.g. "IAF MD 5:2019 iss.4 rev.2".
  controlledCopy String    @default("")
  /// JSON Band[] replacing the baseline bands. Blank means baseline.
  bandOverrides  String    @default("")
  notes          String    @default("")

  verifiedBy User? @relation(fields: [verifiedById], references: [id])
}
```

Overrides replace the whole band array rather than patching individual bands.
A band table is read as a unit against a controlled copy; a per-band diff would
let a partial edit produce a table that exists in no published document.
The UI still *displays* a per-band diff against baseline.

### ImpartialityDeclaration

ISO 17021-1 §5.2.2. Person-level, so one declaration binds across every cycle
for that client rather than being re-entered per cycle.

```prisma
model ImpartialityDeclaration {
  id             String    @id @default(cuid())
  userId         String
  organizationId String
  /// CONSULTANCY | EMPLOYMENT | FAMILY | FINANCIAL | OTHER
  reason         String
  detail         String    @default("")
  declaredAt     DateTime  @default(now())
  /// End of the cooling-off period. Null means permanent.
  expiresAt      DateTime?

  user         User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@unique([userId, organizationId])
}
```

`User` and `Organization` each gain a back-relation. `User` gains
`verifiedTables SchemeTableConfig[]`.

## 4. `src/lib/manday/resolve.ts` — pure

No Prisma import, matching `invoice.ts` and `workflow.ts`.

```ts
export type TableConfig = {
  scheme: string;
  verifiedAt: Date | null;
  controlledCopy: string;
  bandOverrides: string;
};

/** Baseline merged with one scheme's config. Invalid JSON falls back to baseline. */
export function resolveTable(base: SchemeTable, cfg?: TableConfig): SchemeTable;

/** All six, keyed by SchemeId. */
export function resolveTables(cfgs: TableConfig[]): Record<SchemeId, SchemeTable>;

/** Per-band diff for the UI. */
export function bandDiff(base: SchemeTable, resolved: SchemeTable):
  { upTo: number; baseline: number | null; inUse: number | null; changed: boolean }[];
```

Malformed `bandOverrides` resolves to baseline rather than throwing. A settings
row must never be able to take down the APR screen, and baseline-with-a-warning
is the safe reading — it is what the app does today.

Band arrays are validated on write, not on read: ascending `upTo`, positive
`days`, at least one band.

## 5. Injecting tables into the calculation

`computeScheme` and `computeAudit` gain an optional trailing parameter:

```ts
export function computeAudit(input: AuditInput, tables = TABLES): Derivation
```

Defaulting to the baseline keeps `DerivationMachine.tsx` on the marketing site,
`manday.test.ts` and every other existing caller working with no change. Only
the APR page resolves from the database and passes the result down; because
`AprWorkbench` recomputes live in the browser, the resolved tables travel to it
as a prop.

The `!table.verified` warning already flows into `Derivation.warnings`, so
sign-off clears it through the existing mechanism. `resolveTable` sets
`verified` from `verifiedAt !== null`.

## 6. `src/lib/settings-access.ts` — pure

```ts
export const canEditSettings = (roles: Role[]) => roles.includes("ADMIN");
export const canSignOffTables = (roles: Role[]) =>
  roles.includes("ADMIN") || roles.includes("SCHEME_MANAGER");
export const canViewSettings = isStaff;
```

`requireAdmin()` and `requireTableSignOff()` join `requireStaff()` in
`portal-server.ts`. Server Actions are reachable by POST regardless of what the
page renders, so every mutation calls one first — hiding a button is not access
control.

## 7. Server actions — `src/app/settings-actions.ts`

`saveBody`, `saveBilling`, `saveFees`, `saveSchemeTable`, `signOffTable`,
`revokeSignOff`, `createUser`, `updateUser`, `deleteUser`, `addDeclaration`,
`removeDeclaration`.

Every one guards, mutates, writes `log(null, …)`, and revalidates. `log()`'s
first parameter widens to `string | null`.

Deleting a user is refused when they own cycles, sit on an audit team or have
recorded a review — the audit trail must keep pointing at a real person.

## 8. Reading the singleton

```ts
// src/lib/settings-server.ts
export const getBody = () =>
  prisma.certificationBody.upsert({ where: { id: "cb" }, create: {}, update: {} });
```

Upsert rather than `findUnique` plus a seed dependency, so a fresh database and
an un-seeded one both work.

`paymentTermsDays` and `dunningOffsets` are read here and passed into
`invoice.ts` / `dunning.ts`, which stay pure. `PAYMENT_TERMS_DAYS` and `STEPS`
remain exported as the defaults those functions fall back to.

## 9. Routes

```
/settings                  → redirect to /settings/body
/settings/body             identity, accreditation
/settings/billing          currency, prefix, terms, remit-to, dunning offsets
/settings/fees             the fee book
/settings/schemes          six tables, sign-off state, override count
/settings/schemes/[scheme] band editor with baseline diff
/settings/people           users, roles, client scoping
/settings/people/[id]      roles + impartiality declarations
```

`/settings/layout.tsx` renders a sub-nav and calls `requireStaff()`. One new
link in the existing **Configuration** group of `MainNav`, beside Templates.
Panels, `PageHeader`, `Tag`, `Field` and `Empty` all come from `ui.tsx`; no new
UI primitives.

## 10. Tests

- `resolve.test.ts` — override merge, blank means baseline, malformed JSON
  means baseline, `verified` derived from `verifiedAt`, band diff.
- `settings-access.test.ts` — the role matrix.
- `manday.test.ts` gains one case: `computeAudit` with an injected verified
  table produces no verification warning.

`node --test`, matching the existing suite. No new dependencies.

## 11. Explicitly out of scope

- Logo **upload**. `logoUrl` is a URL; file storage is its own problem.
- Per-scheme or per-client fee books. One book; an APR still overrides per cycle.
- Settings history beyond `AuditLog` rows.
- Templates and pipeline stages, which already have editors and stay where they are.
- Authentication. `session.ts` stays a cookie switcher; user admin writes the
  rows that a real auth system would later authenticate against.

## 12. Risks

**Widening `computeAudit`'s signature.** Mitigated by the default parameter:
every existing caller is unchanged, and the change is additive.

**An override can encode a table that matches no published document.** Mitigated
by requiring the controlled-copy reference for sign-off, showing the baseline
diff on every edit, and keeping the unverified warning until someone signs.

**Fee changes are silent.** The fee book affects new APRs only; approved ones
are frozen. Accepted, and it is the correct behaviour.
