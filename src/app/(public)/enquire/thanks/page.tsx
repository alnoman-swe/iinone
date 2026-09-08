import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

import { prisma } from "@/lib/db";

export const metadata = { title: "Thank you" };

/** Where an enquiry lands. Offers the booking link, because the next step after
 *  "we have your details" is a conversation, not another form. */
export default async function EnquiryThanks() {
  const link = await prisma.bookingLink.findFirst({
    where: { active: true, createsLead: true },
    orderBy: { createdAt: "asc" },
    select: { slug: true, name: true, purpose: true },
  });

  return (
    <div className="mx-auto max-w-lg">
      <div className="panel px-8 py-8">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
          <CheckCircle2 size={20} strokeWidth={2} aria-hidden />
        </span>
        <h1 className="page-title mt-5">Thank you — we have it</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Your enquiry is with our business development team and someone will reply within one
          working day. If it is urgent, book a time directly and skip the wait.
        </p>

        {link && (
          <div className="mt-6 border-t border-outline-variant pt-5">
            <Link className="btn" href={`/book/${link.slug}`}>
              {link.name}
            </Link>
            {link.purpose && <p className="help mt-2">{link.purpose}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
