# Multi-tenant auth — design

Date: 2026-09-12. Status: approved.

## Goal

Turn the prototype into an MVP: real sign-up, login and account lifecycle,
with every existing flow (pipeline, cycles, portal, invoicing, diary, public
enquiry) running unchanged inside a per-certification-body tenant.

## 1. Tenancy

- `CertificationBody` is no longer a singleton. Real cuid `id`, plus a unique
  `slug` used in public URLs.
- `bodyId` (FK) is added to the root models — `User`, `Organization`,
  `PipelineStage`, `FormTemplate`, `SchemeTableConfig`, `BookingLink`,
  `Appointment`, `AuditLog`, `EmailMessage` — and to `CertificationCycle`,
  `Invoice`, `Certificate` because their numbers are unique per body.
- Uniques become per-body: `CertificationCycle @@unique([bodyId, reference])`,
  `FormTemplate @@unique([bodyId, key])`, `Invoice @@unique([bodyId, number])`,
  `Certificate @@unique([bodyId, number])`. `SchemeTableConfig` is keyed
  `[bodyId, scheme]`.
- `User.email` stays globally unique: one account belongs to one body.
- Scoping is enforced in `src/lib/db.ts` by a Prisma client extension on
  `$allModels.$allOperations`. For every read, update, delete, count and
  aggregate it merges a tenant predicate into `where`: `{ bodyId }` on models
  that carry it, a relation path on children (`finding → auditEvent.cycle`,
  `payment → invoice`, `site → organization`, `impartialityDeclaration → user`,
  `certificationBody → id`). On `create`/`createMany` of a model carrying
  `bodyId` it sets `data.bodyId`. The tenant id comes from
  `currentBodyId()` (session cookie, request-cached). No session → throw.
- `rawPrisma` is the unscoped client for: auth pages/actions, token-addressed
  public pages (`/pay/[token]`, `/appointment/[token]`, `/book/[slug]`,
  `/[body]/enquire`), the webhook route handler, and the seed.
- A unit test asserts every model in the schema is either in the scoping map
  or in the explicit exemption list (`Session`, `AuthToken`).

## 2. Auth

- Password login. `crypto.scrypt` (N=16384) with a per-user salt, stored as
  `User.passwordHash` (`salt:hash`, hex). Nullable — an invited user has none
  until they set it.
- `Session { id, token @unique, userId, expiresAt }`; 30-day expiry; cookie
  `session` httpOnly, sameSite lax, secure in production. Token is 32 random
  bytes base64url; the DB stores its sha256 so a DB read cannot mint a cookie.
- `AuthToken { id, tokenHash @unique, userId, kind INVITE|RESET, expiresAt,
  usedAt }`. Invite tokens last 7 days, reset tokens 1 hour. Single use.
- `currentActor()` resolves the session → user; no valid session →
  `redirect("/login?next=<path>")`. `Actor` gains `bodyId`.
- Routes: `/login`, `/signup`, `/forgot`, `/set-password/[token]`;
  `logout` server action (deletes the session row, clears the cookie).
- `ActorSwitcher`, `switchActor`, `listActors`, and the "Prototype — no
  authentication" copy are deleted. The spine actor card gets a Sign out
  button.

## 3. Account flows

- **Signup** (`/signup`): body name, slug (derived, editable), country,
  currency, your name, email, password. Creates the body, its first user with
  every staff role, and calls `bootstrapBody(bodyId)` — the default pipeline
  stages, form templates and scheme table configs, extracted from the seed so
  seed and signup share it. Signs in and redirects to `/work`.
- **Staff invite**: Settings › People "Add a person" creates the user without
  a password, mints an INVITE token and sends it through `sendEmail` (new
  kind `AUTH`). The person's row shows a "Copy invite link" control while the
  invite is unclaimed, so the flow works with no email transport.
- **Client invite**: same mechanism; additionally the client page contact
  card gets "Invite to portal" which creates the CLIENT user from the
  organisation's contact and sends the invite. Claiming lands in `/portal`.
- **Forgot password**: `/forgot` takes an email; if a user exists a RESET token
  is sent. The response is identical either way.
- **Public enquiry** moves to `/[body]/enquire` (+ `/thanks`), resolved by
  body slug. Booking links (`/book/[slug]`), appointment and pay tokens stay
  where they are — already globally unique.
- Landing page: "Sign in" and "Get started" replace the "Open the register"
  links.

## 4. Seed

Creates the demo body (slug `grs`) via `bootstrapBody`, gives every seeded
user the password `password`. README lists the demo logins. `npm run db`
unchanged.

## 5. Testing

- `src/lib/auth.test.ts`: hash/verify round trip, wrong password fails,
  token expiry logic.
- `src/lib/tenant.test.ts`: scoping map covers every schema model; predicate
  builder output for a root model, a two-hop child, and `certificationBody`.
- `src/lib/tenant.integration.test.ts`: temp SQLite DB, two bodies; scoped
  `findUnique` by a foreign id returns null, scoped `update` of a foreign id
  throws `RecordNotFound`, `create` lands with the right `bodyId`.

## Out of scope

Email verification, custom domains, SaaS billing, Stripe, magic links,
admin impersonation.
