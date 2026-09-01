# Invoicing & Receivables — Design

Date: 2026-08-31
Status: implemented

## 1. Purpose

The product currently stops at "the client accepted the quote". `Proposal`
carries a `total` and an `ACCEPTED` status and nothing happens after it. This
adds the commercial tail of a certification cycle: raising invoices against the
approved fee schedule, taking payment, chasing what is late, and issuing credit
notes when a figure was wrong.

Scope covers seven subsystems, agreed in brainstorming:

1. Core invoicing (generate, edit, issue, void)
2. Credit notes
3. Multi-currency with a frozen FX rate
4. Per-line tax
5. Server-side PDF rendering
6. Email delivery with an outbox
7. Dunning / reminders
8. Payment gateway behind a provider interface

## 2. Principles carried over from the existing code

These are not new inventions — they are the rules the codebase already follows,
and invoicing must not be the feature that breaks them.

**Money is derived once, never retyped.** `Apr` freezes a `Derivation`;
`Proposal` reads it through `computeFees` and never recomputes a figure of its
own. Invoices continue the chain: a generated invoice's lines come from
`FeeSchedule.years[].lines`, and after that the invoice is the record of what
was billed — not a live view that would silently change if the APR were edited.

**Derived state is not stored.** `src/lib/schedule.ts` stores no dates and
recomputes the whole surveillance programme from `decisionDate`, so a corrected
date corrects everything. Invoice payment state follows the same rule: the
`status` column holds only the lifecycle (`DRAFT | ISSUED | VOID`), and
`PART_PAID`, `PAID` and `OVERDUE` are computed from the payments and the due
date. A badge can therefore never disagree with the money.

**Pure logic lives in `src/lib/`, free of Prisma.** `manday/`, `schedule.ts`,
`pipeline.ts`, `forms.ts` are all importable and unit-tested with `node:test`.
`invoice.ts` and `dunning.ts` join them.

**Guards hold in the action, not in the UI.** `removeSite` re-checks the last
site even though the button is hidden. Every invoicing action re-checks its
precondition server-side.

**Money never gates certification.** Agreed explicitly: no guard is added to
`src/lib/workflow.ts`. Overdue invoices warn loudly and block nothing, so the
certification decision stays demonstrably free of commercial pressure
(ISO 17021-1 §5.2).

## 3. Data model

Six new models. All amounts are `Float` in the invoice's own currency, matching
the existing `Proposal.total` and `CertificationCycle.estimatedValue`. Enums are
`String` because SQLite has none, as the schema header already states.

### Invoice

```prisma
model Invoice {
  id         String  @id @default(cuid())
  cycleId    String
  proposalId String?
  /// INVOICE or CREDIT_NOTE. A credit note carries negative line amounts and
  /// points at the invoice it corrects.
  kind       String  @default("INVOICE")
  creditsInvoiceId String?
  /// Assigned when issued, never on a draft, so drafts cannot burn numbers.
  number     String? @unique
  /// Lifecycle only: DRAFT | ISSUED | VOID. Paid state is derived.
  status     String  @default("DRAFT")
  title      String  @default("")
  notes      String  @default("")
  voidReason String  @default("")

  // --- money
  currency   String  @default("USD")
  /// Rate to the organisation's base currency, frozen at issue. 1 when same.
  fxRate     Float   @default(1)
  fxBase     String  @default("")
  /// Seeds the rate on each new line. Tax itself is per-line.
  defaultTaxRate  Float  @default(0)
  defaultTaxLabel String @default("VAT")

  // --- provenance: which fee-schedule row this came from. 0/"" for ad-hoc.
  scheduleYear  Int    @default(0)
  scheduleStage String @default("")

  // --- dates
  issueDate DateTime?
  dueDate   DateTime?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  cycle        CertificationCycle @relation(fields: [cycleId], references: [id], onDelete: Cascade)
  proposal     Proposal?          @relation(fields: [proposalId], references: [id])
  credits      Invoice?           @relation("CreditOf", fields: [creditsInvoiceId], references: [id])
  creditNotes  Invoice[]          @relation("CreditOf")
  lines        InvoiceLine[]
  payments     Payment[]
  intents      PaymentIntent[]
  emails       EmailMessage[]
  reminders    Reminder[]
}
```

`number` is nullable and unique. SQLite treats NULLs as distinct in a unique
index, so any number of drafts coexist and only issued documents consume a
number.

### InvoiceLine

```prisma
model InvoiceLine {
  id        String @id @default(cuid())
  invoiceId String
  order     Int    @default(0)
  label     String
  qty       Float  @default(1)
  unit      Float  @default(0)
  /// Per-line rate. Seeded from the invoice default when the line is added.
  taxRate   Float  @default(0)
  taxLabel  String @default("")

  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
}
```

Line amount is `qty * unit` and is **not** stored — one place computes money.

### Payment

```prisma
model Payment {
  id         String   @id @default(cuid())
  invoiceId  String
  amount     Float
  method     String   @default("BANK_TRANSFER")
  reference  String   @default("")
  /// Set when the payment arrived through a gateway rather than by hand.
  /// A plain column, not a relation: a settled intent must never cascade-delete
  /// the payment that proves the money arrived.
  intentId   String?
  receivedAt DateTime
  createdAt  DateTime @default(now())

  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
}
```

### PaymentIntent

```prisma
model PaymentIntent {
  id         String   @id @default(cuid())
  invoiceId  String
  provider   String   @default("manual")
  /// Provider's own id (pi_..., or the mock's).
  externalId String   @default("")
  /// Unguessable token in the public pay URL.
  token      String   @unique
  amount     Float
  currency   String
  status     String   @default("PENDING")   // PENDING | SUCCEEDED | FAILED | EXPIRED
  expiresAt  DateTime?
  settledAt  DateTime?
  createdAt  DateTime @default(now())

  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
}
```

### EmailMessage

An outbox row per send attempt. A certification body needs to show what it sent
and when, so this is an audit trail rather than a queue.

```prisma
model EmailMessage {
  id        String   @id @default(cuid())
  invoiceId String?
  to        String
  cc        String   @default("")
  subject   String
  bodyHtml  String
  /// PENDING | SENT | FAILED
  status    String   @default("PENDING")
  provider  String   @default("")
  externalId String  @default("")
  error     String   @default("")
  /// What kind of message: INVOICE | REMINDER | RECEIPT | CREDIT_NOTE
  kind      String   @default("INVOICE")
  sentAt    DateTime?
  createdAt DateTime @default(now())

  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
}
```

### Reminder

Records that a dunning step fired, so the same step never fires twice.

```prisma
model Reminder {
  id        String   @id @default(cuid())
  invoiceId String
  /// The rule that fired, e.g. "BEFORE_7" or "AFTER_30".
  step      String
  sentAt    DateTime @default(now())
  emailId   String?

  invoice Invoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)

  @@unique([invoiceId, step])
}
```

The `@@unique` is the whole idempotency mechanism for dunning — no scheduler
bookkeeping, the database refuses a duplicate.

### Changes to existing models

- `CertificationCycle` gains `invoices Invoice[]`
- `Proposal` gains `invoices Invoice[]`
- `Organization` gains `baseCurrency String @default("USD")` and
  `billingEmail String @default("")`

Nothing existing is renamed or dropped.

## 4. `src/lib/invoice.ts` — pure money

No Prisma import. Takes plain shapes, exactly like `workflow.ts` does with
`WorkflowCycle`.

```ts
export type LineInput  = { label: string; qty: number; unit: number; taxRate: number };
export type PaymentInput = { amount: number };

export type Totals = {
  subtotal: number;      // sum(qty*unit)
  taxByRate: { rate: number; label: string; base: number; tax: number }[];
  tax: number;
  total: number;
  paid: number;
  balance: number;
  baseTotal: number;     // total * fxRate, for the register
};

export function totals(lines, payments, fxRate): Totals

export type InvoiceStatus =
  | "DRAFT" | "ISSUED" | "OVERDUE" | "PART_PAID" | "PAID" | "VOID";

export function statusOf(inv, t: Totals, now: Date): InvoiceStatus
```

`statusOf` precedence, fixed and tested:

1. `VOID` if voided
2. `DRAFT` if not issued
3. `PAID` if `balance <= 0` (tolerance one cent, so rounding never leaves a
   penny outstanding forever)
4. `OVERDUE` if `dueDate < now` — checked **before** `PART_PAID`, because a
   half-paid late invoice is a collections problem, not a part-payment
5. `PART_PAID` if `paid > 0`
6. `ISSUED`

Rounding uses `money()` from `manday/fees.ts`, which is exported for the
purpose, so an invoice and the proposal it came from round identically.

Also here:

```ts
export function draftsFromSchedule(fees: FeeSchedule, defaultTaxRate): DraftInvoice[]
export function ageing(rows, now): { bucket: string; count: number; amount: number }[]
/** A document representing real money owed: not a draft, not a void. */
export const isLive = (status: InvoiceStatus) => boolean
export function creditNoteFrom(invoice): DraftInvoice   // mirrored, negated
export const PAYMENT_TERMS_DAYS = 30;
```

## 5. `src/lib/dunning.ts` — pure reminder rules

```ts
export type Step = { key: string; offsetDays: number; subject: string; tone: "notice" | "chase" | "final" };

export const STEPS: Step[] = [
  { key: "BEFORE_7",  offsetDays: -7, ... },   // courtesy, before due
  { key: "ON_DUE",    offsetDays: 0,  ... },
  { key: "AFTER_7",   offsetDays: 7,  ... },
  { key: "AFTER_30",  offsetDays: 30, ... },
  { key: "AFTER_60",  offsetDays: 60, tone: "final" },
];

/** Which steps are due for this invoice right now and not already sent. */
export function dueSteps(invoice, status, alreadySent: string[], now): Step[]

/** The ONE step to send now, or null. */
export function nextStep(invoice, status, alreadySent, now): Step | null
```

`nextStep` carries two rules, and the second was added after end-to-end testing
showed the first was not enough on its own:

1. Send only the most advanced step whose moment has passed, so an invoice
   nobody has chased in two months gets one final notice rather than four
   emails at once.
2. A step is spent once any step **at or beyond** its point in the sequence has
   gone out. Without this, that same neglected invoice sends `AFTER_60` on the
   first sweep, then finds `AFTER_30` still unsent and sends it on the next,
   then `AFTER_7` — walking backwards and escalating in reverse. The burst is
   not prevented, only spread out, which is worse: the client reads a final
   notice followed by a polite reminder for the same debt.

Only `ISSUED | OVERDUE | PART_PAID` invoices ever produce steps. A `PAID`,
`DRAFT` or `VOID` invoice yields none, so a payment landing mid-chase silently
ends the chase.

## 6. `src/lib/email/` — outbox + Resend

```
email/
  render.ts     // invoice -> { subject, bodyHtml }, pure, testable
  send.ts       // writes EmailMessage, calls the transport, records result
```

`send.ts` reads `RESEND_API_KEY`. Absent, it writes the outbox row with
`status: "PENDING"` and `error: "No transport configured"` and returns without
throwing — the app runs with no config, and the outbox screen shows exactly what
would have gone out. Present, it calls Resend, storing the returned id in
`externalId` or the failure in `error`.

`FROM` comes from `INVOICE_FROM_EMAIL`, defaulting to `billing@example.invalid`.

Sending is never fire-and-forget: the row is written first, so a crash mid-send
leaves evidence.

## 7. `src/lib/payments/` — provider interface

```
payments/
  provider.ts        // the interface + registry
  manual.ts          // working adapter, no secrets
  stripe.ts          // stub, throws a clear "not configured" error
```

```ts
export type Provider = {
  key: string;
  createIntent(args): Promise<{ externalId: string; redirectUrl?: string }>;
  verifyWebhook(rawBody: string, sig: string | null): { externalId, status, amount } | null;
};
```

`manual` mints an intent whose pay page is served by this app and whose "pay"
button settles it directly — the full flow works end to end, with no keys, and
is what the tests exercise. `stripe` is a real file with the correct shape and
a single guard that explains what env vars it needs; dropping in the SDK is one
file's worth of work and touches nothing else.

Selection is `PAYMENT_PROVIDER` env, default `manual`.

**Public surface.** `/pay/[token]` is the one route in this app reachable
without the staff cookie. It looks up `PaymentIntent` by its `token`, which is
32 bytes from `crypto.randomBytes` — an unguessable capability URL, the same
pattern as an emailed payment link anywhere. It renders the invoice read-only
and the pay action. It exposes no cycle, no findings, no other client. Intents
carry `expiresAt` (30 days) and an expired or settled token renders a dead page.

This is deliberately the weakest link in the design and is called out as such:
it is capability security, not authentication. It is appropriate for a payment
link and would not be appropriate for anything else. Documented in the file.

**Interaction with the incoming client portal.** A `CLIENT` role and
`Actor.organizationId` landed in `domain.ts` / `session.ts` during this design.
That is groundwork, not authentication — `currentActor()` is still the cookie
switcher, so a `CLIENT` actor is selectable by anyone and is not yet a security
boundary. The token route therefore stays as designed and does not depend on
the portal.

Two rules this feature adopts now so the portal inherits them for free:

- `canBill` is `ADMIN | SALES` only. `CLIENT` never satisfies it, so no
  invoicing action can be driven from a client session even once one exists.
- Any future portal invoice list must filter on
  `cycle.organizationId === actor.organizationId`. Stated here because the
  moment a portal route reads `Invoice`, an unfiltered query leaks every
  client's billing to every other client. The register at `/invoices` is
  staff-only and deliberately does no such filtering.

`POST /api/webhooks/[provider]` records the settlement: verify the signature,
find the intent by `externalId`, create the `Payment`, mark the intent
`SUCCEEDED`.

Idempotency is the intent's own status, checked and written in one
`prisma.$transaction`: a replayed webhook finds `status === "SUCCEEDED"` and
returns 200 without creating a second `Payment`. This is the guard that matters
most in the whole feature — a double-credited invoice is a refund conversation
with a client.

## 8. `src/lib/pdf/` — @react-pdf/renderer

```
pdf/
  theme.ts        // fonts, the four inks, shared StyleSheet
  InvoiceDoc.tsx  // <Document> for an invoice or credit note
```

Served by `GET /cycles/[id]/invoices/[invoiceId]/pdf/route.ts`, typed with
`RouteContext<'/cycles/[id]/invoices/[invoiceId]/pdf'>`, returning
`renderToStream` as a `Response` with
`Content-Disposition: attachment; filename="INV-2026-0001.pdf"`.

Route handlers are uncached by default, which is what we want — an invoice PDF
must reflect the row at the moment it is fetched.

The PDF is a second rendering of the same data, not a screenshot of the HTML.
The accepted cost is that the two layouts must be kept deliberately in step; the
shared vocabulary is `theme.ts` and the totals come from the same `totals()`
call, so the *figures* cannot diverge even if the spacing does.

Email attaches the same bytes.

## 9. Server actions

Appended to `src/app/actions.ts`, following the established shape: role check
first, guard, mutate, `log()`, `refresh()`, return `{ ok } | { error }`.

Authorisation: `const canBill = (roles) => roles.includes("ADMIN") || roles.includes("SALES")`.

| Action | Guard |
|---|---|
| `generateInvoices(cycleId)` | accepted proposal exists; skips schedule rows already generated for that proposal |
| `createInvoice(cycleId)` | — (blank ad-hoc draft) |
| `saveInvoice(id, formData)` | DRAFT only; replaces lines wholesale |
| `issueInvoice(id)` | DRAFT, ≥1 line, `total > 0`; assigns number, `issueDate = now`, `dueDate = +30d`, freezes `fxRate` |
| `voidInvoice(id, reason)` | ISSUED and zero payments; otherwise the answer is a credit note |
| `createCreditNote(invoiceId)` | parent ISSUED; drafts a mirrored, negated document |
| `settleByToken(token)` | public; the token is the authorisation, re-checked here |
| `recordPayment(id, formData)` | invoice ISSUED, `amount > 0`, `amount <= balance` |
| `deletePayment(paymentId)` | — |
| `emailInvoice(id)` | ISSUED; renders PDF, writes outbox row, sends |
| `createPaymentIntent(id)` | ISSUED, `balance > 0`; returns the pay URL |
| `runDunning()` | sweeps every open invoice, sends each due step once |

**Credit notes settle their parent.** Issuing a credit note posts an `OFFSET`
payment against the invoice it credits, capped at what is outstanding. Recording
the allocation rather than inferring it at read time means the parent's balance
falls, the dunning sequence stops on its own, and someone reconciling the
account finds the credit in the payment history where they are looking for it.

The corollary is that `receivables()` must exclude credit notes, and does so
itself rather than trusting callers: the credit is already reflected in the
parent's `paid`, so counting the note's own negative balance subtracts it twice.
That showed up in testing as an outstanding total *lower* than the overdue
total — an arithmetic impossibility.

**Integration point.** Accepting a proposal generates the drafts. This has to
live on **both** paths that reach `ACCEPTED`:

- `setProposalStatus` in `actions.ts`, when staff record the acceptance
- `clientDecideProposal` in `portal-actions.ts`, when the client accepts in the
  portal

Both call `generateFromAcceptedProposal` in `src/lib/invoicing-server.ts`, which
sits outside the `"use server"` modules precisely so two callers with different
authorisation can share it — the staff button is gated on ADMIN or SALES, and a
CLIENT may not bill but may certainly accept. Idempotent on
(proposal, year, stage), so neither path can duplicate a charge.

`refresh()` gains `revalidatePath("/invoices")`.

## 10. Routes

| Path | What |
|---|---|
| `/invoices` | Receivables register: `StatRow` (billed / collected / outstanding / overdue), ageing table, all open invoices across cycles, "run dunning" button |
| `/invoices/outbox` | The `EmailMessage` log, with resend |
| `/cycles/[id]/invoices` | Invoices for one cycle; new `CycleTabs` entry after Proposal |
| `/cycles/[id]/invoices/[invoiceId]` | The printable document; issue / void / credit / email / pay-link / record payment |
| `/cycles/[id]/invoices/[invoiceId]/pdf` | Route handler, streams the PDF |
| `/pay/[token]` | Public. Outside `(app)`, so it gets no staff chrome |
| `/api/webhooks/[provider]` | Route handler, settlement |

New client components: `InvoiceEditor` (line table), `InvoiceActions`,
`PaymentForm`, `DunningButton`.

`ui.tsx` gains `STATUS_PEN` entries: `ISSUED: blue`, `PART_PAID: amber`,
`PAID: green`, `VOID: muted`, `FAILED: red`, `EXPIRED: muted`.
`DRAFT` and `OVERDUE` already exist.

`domain.ts` gains `INVOICE_STATUSES`, `PAYMENT_METHODS`, `EMAIL_KINDS`,
alongside the existing vocabularies.

`MainNav` gains **Receivables** (`ReceiptText`) in the Operations group with
`also: []`. It must not claim `/cycles`, or the longest-prefix rule in
`useActiveHref` would steal highlighting from Register on every cycle page.

The cycle overview gains a `Callout tone="danger"` when the cycle has overdue
invoices — the warn-not-block decision made visible.

## 11. Tests

`node:test`, matching the five existing suites.

- `src/lib/invoice.test.ts` — per-line tax across mixed rates; rounding against
  `computeFees` on the same figures; all six statuses including the overdue
  boundary at exactly `dueDate`; the one-cent PAID tolerance; overpay rejection;
  `draftsFromSchedule` row count and labels; credit-note negation; ageing bucket
  edges at 0/1/30/31/60/61 days.
- `src/lib/dunning.test.ts` — each step fires once and only once; a PAID invoice
  yields no steps; a step already in `alreadySent` is skipped; before-due vs
  after-due offsets.
- `src/lib/email/render.test.ts` — subject and body carry number, total and due
  date; a credit note renders as a credit note.
- `src/lib/payments/manual.test.ts` — intent lifecycle; `verifyWebhook` parsing,
  including a malformed payload and a bad signature returning `null` rather
  than throwing. Replay idempotency is a database property, so it is asserted
  against the transaction in the route, not here.

## 12. Seed

`prisma/seed.ts` gains, for the existing Bengal and Delta cycles: one paid
invoice, one part-paid, one 47 days overdue, one credit note against a
corrected invoice, and two outbox rows. The register and the ageing table then
have something true to show on a fresh `npm run db`.

`reset()` gains the new tables, children first:
`reminder`, `emailMessage`, `paymentIntent`, `payment`, `invoiceLine`, `invoice`
— before `proposal`.

## 13. Dependencies

Two added: `@react-pdf/renderer` and `resend`.

Pay-link tokens use `node:crypto.randomBytes(32)`, so no id library is added.
No Stripe SDK until the stub is filled in. Dep count goes 4 -> 6.

## 14. Environment

```
RESEND_API_KEY=          # absent -> outbox records, nothing sends
INVOICE_FROM_EMAIL=      # default billing@example.invalid
PAYMENT_PROVIDER=manual  # manual | stripe
APP_URL=                 # absolute base for pay links, default http://localhost:3000
STRIPE_SECRET_KEY=       # unused until the stub is implemented
STRIPE_WEBHOOK_SECRET=
```

All optional. `npm run db && npm run dev` works with an empty `.env`.

## 15. Explicitly out of scope

- Client login, and any portal invoice screen. `/pay/[token]` is a capability
  URL, not an account. When real auth replaces the cookie in `session.ts`, a
  portal invoice view becomes worth building on top of these same models; it is
  not in this scope.
- Accounting export (Xero, QuickBooks, CSV ledger).
- Partial credit allocation across several invoices — a credit note points at
  exactly one parent.
- Live FX rates. The rate is entered and frozen; that is what an audit trail
  needs.
- Tax jurisdiction rules. Rates are entered, not derived from an address.
- Payment plans / instalment schedules as a first-class object. Part payments
  are recorded; a promised schedule is not modelled.

## 16. Risks

**Dunning claims its step before sending, not after.** The unique
(invoiceId, step) is the only thing between a client and a duplicate chase, so
it is taken as a lock rather than written as a receipt. A refused claim means a
concurrent sweep holds that step: skip it quietly, rather than letting the
exception abort the sweep and leave every remaining invoice unchased. The claim
stands even when the transport fails, so a client with a broken mailbox is not
re-chased on every run; the failure is recorded in the outbox.

**Building in one pass, no phase gates.** Chosen deliberately. Nothing is
verifiable until the whole thing is in, and a failure in any subsystem hides the
others. Mitigated by the pure `src/lib/` modules being tested independently of
the UI, so the money, the dunning rules and the provider flow can be proven
correct before a single page renders.

**The PDF is a second layout.** Figures cannot diverge; spacing can. Accepted.

**`/pay/[token]` is a public route in an app with no auth.** Scoped to a single
intent, unguessable, expiring, and exposing nothing but one invoice.

**Dep count goes from 4 to 6.** `@react-pdf/renderer` is the heavy one at ~2MB.
It is pure JS and runs serverless, unlike the Puppeteer alternative.
