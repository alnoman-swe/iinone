# IINONE — certification body CRM

A lead-to-certificate system for a management-system certification body: sales
pipeline, application review, audit programme (APR) with an IAF-rule manday
engine, proposals and fees, Stage 1/Stage 2 audits, technical review, the
certification decision, surveillance and recertification — with ISO 17021-1
impartiality guards enforced at every transition.

Full requirements live in [docs/SRS.html](docs/SRS.html).

## Getting started

```bash
cp .env.example .env
pnpm install
pnpm db        # apply migrations to DATABASE_URL (Railway dev DB), seed demo data
pnpm dev       # web http://localhost:3000, API http://localhost:4000/api
pnpm test      # core logic, API end-to-end (incl. cross-tenant), web utilities
```

Stack: Next.js (App Router) for the web app, NestJS for the API, Prisma on
Postgres, pnpm workspaces. Passwords are `crypto.scrypt`, sessions are a table
and an httpOnly cookie.

| Package | What |
|---|---|
| `apps/api` | NestJS API. Owns the database: Prisma schema, migrations and the demo seed live here. |
| `apps/web` | Next.js app. No database access: pages read `api()`, forms are server actions that `send()` to the API. |
| `packages/core` | Pure domain logic (workflow, manday engine, invoicing, booking, forms…) shared by both. No I/O. |

### How the pieces talk

- The browser only ever talks to the web app. `/api/*` is rewritten to Nest
  (`next.config.ts`), so the session cookie is first-party.
- Server components and server actions call the API with the browser's cookie
  (`apps/web/src/lib/api.ts`). Response types come straight from the API's
  services: `api<Data<ClientsService["overview"]>>(`/clients/${id}`)` — the API
  emits `.d.ts` files and web imports them as types only.
- Every API route needs a session (`SessionGuard`) and is **staff-only unless
  marked** `@ClientsAllowed()` (portal) or `@Public()` (login, booking pages,
  pay links, webhooks). A forgotten decorator fails closed.
- Every query behind a session goes through `prisma.scoped(bodyId)`, which
  confines it to one certification body (`packages/core/src/tenant.ts`). A
  foreign or missing id is a 404.
- Password hashes and uploaded file bytes are omitted from every query unless
  one asks for them by name.

### Schema changes

Edit `apps/api/prisma/schema.prisma`, then `pnpm --filter api db:migrate`.

### Production

`pnpm build`, then `pnpm --filter api start` and `pnpm --filter web start`.
`API_URL` must be set when the web app is **built**: the `/api` rewrite is
fixed at build time.

## Signing in

Multi-tenant: every certification body is its own register, and nothing
crosses the line. Create one at `/signup`, or use the seeded demo body
(slug `grs`) — every seeded person has the password `password`.

| Who | Email |
|---|---|
| Certification administrator | `imran@grs.example` |
| Business development | `sara@grs.example` |
| Scheme manager | `farhana@grs.example` |
| Auditor | `kamal@grs.example` |
| Technical reviewer | `tanvir@grs.example` |
| Certification decision maker | `rashed@grs.example` |
| Client — Meghna Textiles (lead) | `anwar@meghnatex.example` |
| Client — Bengal Agro (mid-cycle) | `shirin@bengalagro.example` |
| Client — Delta Systems (certified) | `rifat@deltasystems.example` |

### Platform console

`/platform` is the SaaS operator's view across every certification body:
usage, money and lifecycle charts, every tenant and person, and the account
controls — suspend or reactivate a body, send a reset link, sign someone out
everywhere, or sign in as them for support. Every one of those is written into
the tenant's own audit trail. The operator is not a
tenant account: sign in at `/login` with `SUPER_ADMIN_EMAIL` and
`SUPER_ADMIN_PASSWORD` from the `.env` and you land on `/platform`. Leave either
blank to switch the console off. Everyone else gets a 404.

Staff are added from Settings › People and clients from their record
("Invite to the portal"); both get a single-use set-password link. With no
`RESEND_API_KEY` the link is recorded in the outbox and shown on the person's
page until it is claimed, so the whole flow works on an empty `.env`.

Public pages live under the body's slug: `/grs/enquire`, `/grs/book/<link>`.

Environment (`.env.example`): `DATABASE_URL`, `APP_URL` (what public links are
built from), `API_URL` (where the web app reaches the API), `RESEND_API_KEY`
and `INVOICE_FROM_EMAIL` (email transport, optional), `PAYMENT_PROVIDER`.

## Where things live

| Area | Files |
|---|---|
| Manday & fee engine (IAF MD 5 / MD 1 / MD 11) | `packages/core/src/manday/` |
| Lifecycle state machine & impartiality guards | `packages/core/src/workflow.ts` (run by `apps/api/src/cycles/`) |
| Surveillance/recert date derivation | `packages/core/src/schedule.ts` |
| Sales board arithmetic | `packages/core/src/pipeline.ts` |
| Dynamic form schemas (DB-backed, edited in-app) | `packages/core/src/forms.ts` |
| Cycle API (workflow, APR, audits, findings) | `apps/api/src/cycles/` |
| One API module per area | `apps/api/src/{auth,clients,cycles,invoices,work,appointments,settings,portal}/` |

Everything in `packages/core` is pure and tested with `node --test`; the API
and UI sit on top of it.

---

## Single-site and multi-site audits

The product does not ask you to pick a mode. A cycle is single-site or
multi-site purely because of how many permanent sites the client has, and every
downstream flow reads that same fact. Add a second site and the pricing,
planning and certificate all change on their own.

### Where sites live

Sites belong to the **organisation**, not to the cycle, so they survive
recertification. Each one is a name, an address, a headcount and one of three
types:

| Type | Meaning | Effect |
|---|---|---|
| Head office | The central function. Exactly one per organisation. | Audited on **every** visit, never sampled away. |
| Satellite | A permanent site under the same management system. | Counts toward the headcount, enters the sample. |
| Temporary | Construction site, installation project, and similar. | Excluded from headcount **and** from the sample (IAF MD 1 §9.1). |

Creating a lead creates one head office from the *Employees* field, so the
default cycle is single-site. Add, inspect and remove sites on the cycle's
**Overview** tab — the panel states which regime the cycle is in and, when
multi-site, how large each sample will be. The last remaining site cannot be
deleted; the manday tables need a headcount to sit on.

### How the two paths differ

**Single site.** No satellites, so nothing is sampled. Duration is the IAF MD 5
table value for the headcount, plus the usual shift, HACCP and ± adjustments.
Every visit covers the whole organisation. The certificate names the one
address.

**Multi-site.** Three things change, all automatically:

1. **Pricing** (`packages/core/src/manday/index.ts`). The table value is computed on the
   *combined* permanent headcount, then a sample of `y = ⌈√x⌉` satellites adds
   time on top — each sampled site contributing half its own table duration,
   with a half-day floor. The APR derivation shows this as its own step, citing
   IAF MD 1:2018 §9.1.2 and naming the sites in the sample, so the working is
   auditable.
2. **Planning** (`planAudit` in `apps/api/src/cycles/cycles.service.ts`). Every audit event records
   the sites it covers in `sampledSiteIds`. The sample is the head office plus
   `⌈m·√x⌉` satellites, where `m` is 1 for Stage 1 / Stage 2, 0.6 for
   surveillance and 0.8 for recertification. Short-notice/special audits use the
   Stage 2 factor. The Audits tab shows the sample on each visit card.
3. **The certificate.** A multi-site certificate carries a printed **annex**
   listing every permanent site with its address and headcount, and the
   certificate face refers to it — IAF MD 1 §9.5.3 does not allow a multi-site
   certificate that names only the head office.

### Sample rotation

Sampling the same three biggest satellites for three years running is a
conformance failure: IAF MD 1 wants the whole estate seen across the cycle.
`siteSample()` therefore takes the sites already visited on earlier audits of
the cycle and sorts by *least often visited first*, then by size, then by id.
The result stays deterministic — the same estate and the same history always
produce the same sample, which matters when an assessor asks why a given site
was chosen — while still working through the estate visit by visit.

Selection order, in one line:

```
head office always → satellites by (times already visited ↑, employees ↓, id)
```

### What is deliberately not built

- **No per-site scope statements.** One scope covers the whole certificate. Add
  them when a client genuinely needs different scopes per site.
- **No site-level findings.** A finding belongs to the audit event, which
  already records which sites it covered. Add a `siteId` when someone needs to
  filter non-conformities by location.
- **The 50% sampling factor is flat** (`SITE_FACTOR`). It is not a full per-site
  MD 5 computation. Replace it if an accreditation body challenges the model —
  it is a single constant, marked in the source.
- **No MD 1 §9.1.3 eligibility check** (whether the client qualifies for
  multi-site sampling at all: central control, common system, internal audit
  programme). That judgement stays with the scheme manager and is recorded in
  the application review.
