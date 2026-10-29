import Link from "next/link";

import { prisma, withBody } from "@/lib/db";
import { bodyBySlug } from "@/lib/public-server";
import { submitEnquiry } from "@/app/booking-actions";
import { SCHEME_NAMES } from "@iinone/core/domain";
import { Callout, Req } from "@/components/ui";

export const metadata = { title: "Enquiry" };

/**
 * The new-lead URL.
 *
 * One stable public address rather than a token per campaign: a link that
 * expires is a link that loses enquiries, and a certification body puts this on
 * a website, an email signature and a tender response and then forgets about
 * it. `?src=` tags where it was shared, and lands on the lead as its source, so
 * the board can still say which channel produced the work.
 *
 * A submission opens a lead in the first column of the sales board — the board
 * is the triage queue, so there is no second inbox for anyone to forget.
 */
export default async function EnquirePage({ params, searchParams }: PageProps<"/[body]/enquire">) {
  const [{ body: slug }, { src, e }] = await Promise.all([params, searchParams]);
  const source = Array.isArray(src) ? src[0] : src;
  const body = await bodyBySlug(slug);

  const link = await withBody(body.id, () =>
    prisma.bookingLink.findFirst({
      where: { active: true, createsLead: true },
      orderBy: { createdAt: "asc" },
      select: { slug: true, name: true },
    }),
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <p className="eyebrow">Enquiry</p>
        <h1 className="page-title mt-2">Tell us what you need certified</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          A few lines is enough to get a realistic answer on scope, timing and cost. Someone from our
          business development team will come back to you within one working day.
        </p>
        {link && (
          <p className="mt-3 text-sm">
            Would rather talk?{" "}
            <Link className="font-semibold text-primary underline" href={`/${body.slug}/book/${link.slug}`}>
              {link.name}
            </Link>
          </p>
        )}
      </header>

      <form action={submitEnquiry.bind(null, body.slug)} className="panel">
        <div className="space-y-5 px-6 py-6">
          {e && (
            <Callout tone="danger">
              We need your organisation&apos;s name and an email address to reply to.
            </Callout>
          )}

          {source && <input type="hidden" name="src" value={source} />}

          {/* Spam trap. A person never sees it; a bot fills every field. */}
          <div aria-hidden className="hidden">
            <label htmlFor="nickname">Leave this empty</label>
            <input id="nickname" name="nickname" tabIndex={-1} autoComplete="off" />
          </div>

          <p className="help">
            Fields marked <span aria-hidden>*</span>
            <span className="sr-only">with an asterisk</span> are required.
          </p>

          <div>
            <label className="label" htmlFor="name">
              Organisation name <Req />
            </label>
            <input id="name" name="name" className="input" required autoComplete="organization" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="sector">
                What you do
              </label>
              <input id="sector" name="sector" className="input" placeholder="Textile manufacturing" />
            </div>
            <div>
              <label className="label" htmlFor="country">
                Country
              </label>
              <input id="country" name="country" className="input" autoComplete="country-name" />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="contactName">
                Your name
              </label>
              <input id="contactName" name="contactName" className="input" autoComplete="name" />
            </div>
            <div>
              <label className="label" htmlFor="contactEmail">
                Email <Req />
              </label>
              <input
                id="contactEmail"
                name="contactEmail"
                type="email"
                className="input"
                required
                autoComplete="email"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="contactPhone">
                Phone
              </label>
              <input id="contactPhone" name="contactPhone" type="tel" className="input" autoComplete="tel" />
            </div>
            <div>
              <label className="label" htmlFor="employees">
                How many people work there
              </label>
              <input
                id="employees"
                name="employees"
                type="number"
                min={1}
                className="input"
                placeholder="120"
              />
            </div>
          </div>

          <fieldset>
            <legend className="label">Which standards?</legend>
            <p className="help mb-2">Not sure yet is a perfectly good answer — leave them all unticked.</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(SCHEME_NAMES).map(([id, label]) => (
                <label
                  key={id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-primary/10"
                >
                  <input type="checkbox" name="standards" value={id} className="accent-primary" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="label" htmlFor="message">
              What would you like certified?
            </label>
            <textarea
              id="message"
              name="message"
              className="input"
              placeholder="Sites, processes, whether you hold a certificate already, and any deadline you are working to."
            />
          </div>

          <div>
            <label className="label" htmlFor="website">
              Website
            </label>
            <input
              id="website"
              name="website"
              className="input"
              placeholder="https://"
              inputMode="url"
              autoComplete="url"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 border-t border-outline-variant bg-surface-container-low px-6 py-4">
          <button className="btn btn-lg" type="submit">
            Send the enquiry
          </button>
          <p className="help">We use these details only to answer you.</p>
        </div>
      </form>
    </div>
  );
}
