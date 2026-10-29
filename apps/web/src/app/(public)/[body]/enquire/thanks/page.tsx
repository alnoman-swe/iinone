import Link from "next/link";
import { CheckCircle } from "@/components/icons";

import { prisma, withBody } from "@/lib/db";
import { bodyBySlug } from "@/lib/public-server";

export const metadata = { title: "Thank you" };

/** Where an enquiry lands. Offers the booking link, because the next step after
 *  "we have your details" is a conversation, not another form. */
export default async function EnquiryThanks({ params }: PageProps<"/[body]/enquire/thanks">) {
  const body = await bodyBySlug((await params).body);
  const link = await withBody(body.id, () =>
    prisma.bookingLink.findFirst({
      where: { active: true, createsLead: true },
      orderBy: { createdAt: "asc" },
      select: { slug: true, name: true, purpose: true },
    }),
  );

  return (
    <div className="mx-auto max-w-lg">
      <div className="panel px-8 py-8">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
          <CheckCircle size={20} aria-hidden />
        </span>
        <h1 className="page-title mt-5">Thank you — we have it</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Your enquiry is with our business development team and someone will reply within one
          working day. If it is urgent, book a time directly and skip the wait.
        </p>

        {link && (
          <div className="mt-6 border-t border-outline-variant pt-5">
            <Link className="btn" href={`/${body.slug}/book/${link.slug}`}>
              {link.name}
            </Link>
            {link.purpose && <p className="help mt-2">{link.purpose}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
