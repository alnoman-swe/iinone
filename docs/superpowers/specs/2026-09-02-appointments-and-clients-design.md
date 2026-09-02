# Appointments, public doors, and the client register — Design

## 1. Purpose

Three gaps, all on the commercial side of the product:

1. **No diary.** Every meeting a certification body agrees to — a first
   discovery call, an opening meeting, a surveillance planning call — lived in
   somebody's personal calendar. Nothing in the register knew a meeting existed,
   so a client asking "when are we speaking" could only be answered by the one
   person who booked it, and two auditors could be promised the same afternoon.
2. **No public door.** A lead could only be created by staff typing it into the
   board. An enquiry from the website arrived as an email, and became a lead
   whenever somebody remembered to retype it.
3. **No client record.** The register lists *files* (`CertificationCycle`).
   Nothing listed *organisations*, so a client between an expiring certificate
   and the next sale had no home — their contacts, sites, money and history were
   only reachable through a cycle that might no longer be live.

## 2. Principles carried over from the existing code

- **Pure decisions, separate I/O.** `booking.ts` is Prisma-free and unit-tested;
  `booking-server.ts` does the loading and formatting. Same split as
  `portal.ts` / `portal-server.ts` and `invoice.ts` / `invoicing-server.ts`.
- **Capability tokens for anything public.** `/appointment/[token]` is the same
  mechanism as `/pay/[token]`: 32 bytes from `crypto.randomBytes`, exposing one
  record and nothing else. No account, no password, no navigation out.
- **Derived, never stored.** Slots are computed from a weekly availability
  pattern minus what is booked, on every read. Changing the working week never
  migrates a calendar, and there is no stored slot to disagree with the diary.
- **Refuse at the write, not at the render.** A server action is reachable by
  POST whether or not a page rendered its form, so every public action
  re-derives its own offer instead of trusting the posted one.

## 3. Data model

Two new models, plus one nullable column on `AuditLog`.

### BookingLink
The shareable page. `slug` is the whole URL — `/book/<slug>` — minted once from
the name so a printed card keeps working through a rename. `availability` is a
JSON array of `{ day, from, to }` weekly windows. `createsLead` decides whether a
stranger booking opens a lead; off for links only sent to existing clients.

### Appointment
A meeting in a diary. Deliberately **not** an `AuditEvent`: an audit visit is an
accredited activity with mandays, a team and findings, and must never be
creatable by a prospect clicking a link. `organizationId` and `cycleId` are both
nullable — a stranger's first call belongs to neither yet. `contactName/Email/
Phone` are plain columns rather than a `User` relation, because a public booker
has no account and the body still has to be able to say who it agreed to meet.
`token` is that booker's own handle on the meeting.

### AuditLog.organizationId
Nullable, added so that things which happen to a *client* rather than to one of
their files — a contact change, a site added, a client created before any
certification exists — are findable. Without it those rows were orphans.

## 4. Slot arithmetic

`slotsFor(link, { busy, now })` cuts each weekly window into whole slots of the
link's duration, drops anything inside the notice period, drops anything
overlapping a live appointment, and returns every day out to the horizon
(including empty ones, so the picker can grey a date rather than silently skip
it). `isOffered()` is the same function asked about one instant.

That symmetry is the security property: the public page renders from `slotsFor`,
and `bookSlot` re-runs it before writing. A hand-crafted POST for 03:00, for a
slot someone else took thirty seconds ago, or for a time in the past all fail the
same check. Overlap is half-open, so a meeting ending at 10:00 does not block one
starting then.

## 4a. Timezones

An office hour is a *civil* time — "Monday 09:00" — and means nothing until you
say where. The server might run in Frankfurt, the body might be in Dhaka and the
client booking might be in São Paulo, so the machine's own clock is never
consulted: `timezone.ts` converts civil times to instants in a named IANA zone,
using `Intl.DateTimeFormat` to read an offset back out (two passes, so the days
either side of a daylight-saving change come out right). `npm test` is run under
several `TZ` settings to prove the suite is independent of the machine.

Four zones exist, answering four different questions:

| Zone | Where it lives | What it decides |
|---|---|---|
| The body's | `CertificationBody.timeZone`, Settings → Certification body | What office hours mean, and the fallback for everything else |
| A person's | `User.timeZone`, Settings → People (blank inherits) | What that member of staff's diary reads in, and how a time they type is interpreted |
| A link's | `BookingLink.timeZone` (blank inherits) | Which zone *that* page's hours are kept in, for a body with a second office |
| A booker's | `Appointment.timeZone`, captured from the browser | The clock their confirmation email and manage page are written in |

Instants are stored absolute; a zone is only ever a *reading* of one. Which
reading applies is decided per surface:

- **Staff screens** render server-side in the reader's zone, labelled, because
  it is known before the page is sent.
- **Public and portal screens** render server-side in the body's zone and then
  switch to the visitor's own after hydration, via `useSyncExternalStore` — the
  server snapshot is the body's zone, so the first client render matches the
  HTML exactly and there is no mismatch. The booking page also groups slots by
  the *viewer's* calendar day, since a Monday morning in Dhaka is Sunday evening
  in Honolulu, and offers a zone picker in case the browser guessed wrong.
- **Emails** are written in the zone the recipient booked in, with the zone
  named next to the time.

A posted zone decides how somebody is *written to*, never which instants they
may take: `bookSlot` re-derives the link's own zone server-side before checking
the offer.

## 5. Surfaces

**Staff** — `/appointments`: the whole diary (agenda grouped by day, filtered in
the browser since the page is already loaded), the booking links with their URLs,
and the new-lead link. `/clients`: the organisation register, and `/clients/[id]`
a six-tab record — overview, certifications, sites, appointments, billing,
activity — with the same furniture as a cycle record.

**Client portal** — `/portal/[cycleId]/appointments`: what is booked, and the
same booking flow, attached to their certification. `bookSlot` honours a posted
`cycleId` only for the signed-in client who owns it.

**Public** — `/book/[slug]`, `/appointment/[token]`, `/enquire`, in a
`(public)` route group carrying the certification body's own letterhead rather
than the product's chrome.

## 6. The new-lead URL

One stable public address, not a token per campaign: a link that expires is a
link that loses enquiries, and this one goes on a website and in an email
signature and is then forgotten about. `?src=` tags where it was shared and lands
on the lead as its source. A submission opens a lead in the **first column of the
sales board** — the board is the triage queue, so there is no second inbox for
anyone to forget to check.

Spam and duplicate handling: a hidden `nickname` honeypot (a person never sees
it, a bot fills every field), and an email already on file records a repeat
enquiry against that client instead of opening a duplicate organisation for
somebody to merge by hand.

## 7. One writer per fact

Three doors now open onto "create a lead" — the board, the enquiry form, and a
booking by a stranger — so reference numbering, the head-office site and the
landing column moved into `lead-server.ts`. Sites are reachable from the cycle,
the client record and the portal, so the two rules that matter (exactly one head
office; never the last site) moved into `site-server.ts` and every entry point
calls it. Booking-link windows are validated by `normaliseWindows()`, used by
both the save action and every read, so a window that could not be typed into the
form cannot be posted into the database either.

## 8. Deliberately not built

- **Reschedule in place.** Cancel-and-rebook, because a rescheduled meeting that
  keeps its id loses the record of what was originally agreed.
- **Calendar sync (iCal/Google).** The diary is authoritative here; export is a
  feed, not a data model change, and can be added without touching this schema.
- **Round-robin across several auditors** and **buffer time between meetings** —
  both additive to `BookingLink`.
- **A per-client display zone.** A client's portal follows their browser, which
  is right until somebody reads it on a laptop that is still set to home.
- **Rate limiting on the public forms.** The honeypot and the duplicate-email
  check are what stand today; a real deployment wants an IP-based limit at the
  edge rather than in the action.
