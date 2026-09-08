# Client-facing accessibility and ease-of-use upgrade — Design

## 1. Purpose

An audit of the customer portal, the public doors (`/enquire`, `/book`,
`/appointment`, `/pay`) and the shared primitives they render through found a
well-built base with systematic gaps: one text token below WCAG AA contrast,
identical page titles everywhere, no skip link, raw enum strings shown to
clients, unannounced errors, no `autoComplete`, placeholder-as-label in the
site editor, colour-only selection in booking, and three dead ends (an invoice
with a live payment link that says "contact us", documents that cannot be
opened, no contact detail in the portal). The staff register is audited in the
same pass and receives the same classes of fix.

## 2. Principles

- **Fix at the token or primitive, not the call site.** One colour value, one
  `Callout` role, one label map — every screen inherits it.
- **Native first.** `autoComplete`, `aria-pressed`, `role="status"`,
  `<a href="#main">`, `window.confirm` (already the codebase's pattern).
- **No new dependencies, no new components** unless a screen has no primitive
  to compose from.

## 3. Phase A — foundations (shared)

- `--color-outline` and `--color-charcoal-500` move from `#7d8697` (3.67:1) to
  `#667080` (5.0:1 on white, 4.5:1 on every surface tint). `.stamp`,
  `text-faint`, placeholders and every margin note pass AA.
- Root `metadata.title` becomes a template (`%s · IINONE`); every page exports
  a title.
- Skip link (`.skip-link`, visible on focus) in the app, portal and public
  layouts; `<main id="main">`.
- `Callout` carries `role="alert"` (danger) / `role="status"` (success).
- `AUDIT_STATUSES` and `CERTIFICATE_STATUSES` label maps in `domain.ts`.
- Touch targets: `btn-sm`, `spine-link`, `doc-tab` reach 44px under
  `@media (pointer: coarse)`.
- No text below 11px carrying content.

## 4. Phase B — forms and flows

- `autoComplete` on every personal field (enquiry, booking, contact details).
- Visible labels in the portal site editor.
- `aria-pressed` on booking slots and day tabs; `aria-current="true"` on form
  section buttons; `progressbar` role on completeness; hidden "(required)"
  text; disabled Submit described by the missing-answers list.
- Application form: questions before the section list on narrow screens.
- Confirmation before accepting or declining a proposal.
- "Saved." and errors announced (`role="status"` / `role="alert"`).
- Mobile portal nav wraps instead of clipping; badge counts carry hidden text.
- `CycleSwitcher` navigates with the router.

## 5. Phase C — dead ends

- Portal invoice shows **Pay now** when a pending, unexpired payment intent
  exists for it.
- Portal footer shows the certification body's contact line from Settings.
- Issued documents open read-only in the portal where a renderable snapshot
  exists.

## 6. Phase D — staff register

Same defect classes, found by a whole-`(app)` sweep: raw enums, icon-only
controls without names, placeholder-only labels, unexplained disabled buttons,
colour-only toggles, unconfirmed destructive actions, unannounced messages,
missing page titles, hover-only affordances without focus equivalents,
keyboard access to the pipeline board.

## 7. Verification

`npx eslint src`, `npx tsc --noEmit`, `npm test`, a contrast script for the two
token values, and a keyboard-only pass through booking and the application
form. One commit per phase.

## 8. Non-goals

Dark mode, a component library, i18n, authentication.
