This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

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

1. **Pricing** (`src/lib/manday/index.ts`). The table value is computed on the
   *combined* permanent headcount, then a sample of `y = ⌈√x⌉` satellites adds
   time on top — each sampled site contributing half its own table duration,
   with a half-day floor. The APR derivation shows this as its own step, citing
   IAF MD 1:2018 §9.1.2 and naming the sites in the sample, so the working is
   auditable.
2. **Planning** (`planAudit` in `src/app/actions.ts`). Every audit event records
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
