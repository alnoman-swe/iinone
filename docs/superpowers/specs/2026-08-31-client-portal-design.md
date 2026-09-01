# Client portal — design

Date: 2026-08-31
Status: built. Routes revised 2026-09-01 after review — see §2.

## Problem

The product has seven internal roles and no client-facing surface. Clients
currently have no way to submit an application, see where their certification
stands, respond to a non-conformity, or retrieve their certificate. Every one
of those interactions happens off-system today.

## Premise the design rests on

`check()` in `src/lib/workflow.ts` enforces roles on **state transitions
only**. Every other server action in `src/app/actions.ts` — `saveForm`,
`updateFinding`, `approveApr`, `recordReview` and the rest — has no role guard
and no ownership check. That is sound while every actor is trusted staff. A
client portal ends that assumption, so **authorization is the substance of this
work**; the pages are the easy part.

Server actions are invocable by action ID from anywhere. Rendering a page
without a button is not access control.

## Non-goals

- Messaging / notifications — no email transport exists in this repo.
- Document upload by the client — no file storage exists.
- Invoicing and payment.
- Public certificate verification by third parties.

Each is a separate feature that needs a subsystem this repo does not yet have.

## 1. Identity

Chosen deliberately: extend the existing cookie-based actor switcher rather
than build a second auth system. This preserves the prototype premise stated in
`src/lib/session.ts` ("Replace this one function to add real auth") and keeps
effort on scoped access instead of login plumbing.

- `domain.ts` — add `CLIENT: "Client"` to `ROLES`.
- `schema.prisma` — `User.organizationId String?` plus relation;
  `Organization.users User[]`.
- `session.ts` — `Actor` carries `organizationId: string | null`.
- `seed.ts` — two client users bound to existing seeded organizations, so the
  actor dropdown can switch into the portal.

No other schema change. `RESPONDED` already exists in `FINDING_STATES`.

## 2. Routes

Revised 2026-09-01. The first build used three routes and no navigation, on the
reasoning that a client visits rarely and wants one page. That was wrong: it
read as a brochure rather than a product, and it gave a client no way to find
anything. The portal now carries the same Registry furniture as the register —
dark spine, mint pen-bar on the active item — scoped to one certification.

| Route | Contents |
|---|---|
| `/portal` | Chooser. Redirects straight through when the client holds one certification. |
| `/portal/[cycleId]` | Overview: stat row, what we need from you, live proposal, the journey, scope |
| `/portal/[cycleId]/application` | The application form |
| `/portal/[cycleId]/audits` | Schedule, audit days, named team, conclusions |
| `/portal/[cycleId]/findings` | Non-conformities, grouped by audit, with the response form |
| `/portal/[cycleId]/documents` | Certificate and issued documents |
| `/portal/[cycleId]/invoices` | Issued invoices and credit notes, balances, ageing. Drafts never appear. |
| `/portal/[cycleId]/organisation` | Sites and contact details |

`(portal)/portal/[cycleId]/layout.tsx` holds the spine, a cycle switcher for
clients with several certifications, and nav badges counting only what is
actionable — an unsubmitted application, open findings, unpaid invoices.

**Signature element:** the certification journey on the overview. The eleven
`MAIN_PATH` stages as an ordered rail, each described in the client's terms
rather than the register's, marking where they are and what happens next. The
stages are a real sequence, which is what earns the numbering.

`requireClientCycle` is wrapped in React `cache`, so the layout and the page it
wraps share one query.

## 3. Authorization

### 3a. One choke point

New `src/lib/portal.ts`:

- Pure predicates, unit-testable with no database: `ownsCycle`,
  `clientFindingPatch`, `sitesLocked`.
- `requireClientCycle(cycleId)` — loads the actor, asserts the `CLIENT` role,
  asserts `cycle.organizationId === actor.organizationId`, throws otherwise.

Every portal page and every portal action calls it first. The split mirrors the
existing separation between pure `workflow.ts` and I/O-performing `actions.ts`.

### 3b. Client actions are separate, narrow, and delegating

New `src/app/portal-actions.ts`. Each guards, then delegates to the existing
action:

- **Application** — save and submit. Reuses `saveForm` / `submitForm`, which
  already lock the record on submit and drive the cycle to
  `APPLICATION_REVIEW`.
- **Findings** — `clientRespondToFinding` writes `correction`, `rootCause` and
  `correctiveAction`, and **forces `status` to `RESPONDED`**. A client can
  never set `CLOSED` or `VERIFIED` on their own non-conformity; an auditor
  verifies. This is the impartiality-critical rule of the whole feature.
- **Proposal** — `clientDecideProposal` accepts `ACCEPTED` or `DECLINED` only.
  Acceptance drives the cycle to `CONTRACTED` through the normal guarded
  transition, never by writing `state` directly.
- **Sites and contacts** — `clientSaveSites` refuses once an approved APR
  exists, so the basis of a frozen manday calculation cannot shift underneath
  it.

### 3c. Guarding the existing staff actions

Not optional, and a larger diff than the portal itself. A one-line
`await requireStaff()` at the top of each mutating export in `actions.ts`.

**Exception:** `saveForm` and `submitForm` take a "staff **or** owning client"
guard instead. `SchemaForm` imports both directly (`SchemaForm.tsx:15`), and
the portal reuses that component; a blanket `requireStaff` would break the
portal's own application page. Widening those two guards is far cheaper than
prop-drilling injected actions through a 438-line client component.

### 3d. Redirects

`CLIENT` landing in the `(app)` group redirects to `/portal`; a non-`CLIENT`
landing in `(portal)` redirects to `/register`. Convenience and defence in
depth — the guards above remain the boundary.

## 4. Testing

`src/lib/portal.test.ts`, matching the existing pure-function `node:test` style
used by `workflow.test.ts` (no database, no fixtures):

- A client of organization A cannot reach organization B's cycle.
- A client response to a finding cannot produce `CLOSED` or `VERIFIED`.
- Sites lock once an approved APR exists.

## Risks

- **3c touches nearly every action in `actions.ts`.** Mechanical, but wide.
  Omitting it would leave the portal a privilege-escalation hole rather than a
  feature, so it ships with the portal or not at all.
- Widening `saveForm` / `submitForm` (3b) is the one place where a client and
  staff share an entry point. It needs the closest review of anything here.
