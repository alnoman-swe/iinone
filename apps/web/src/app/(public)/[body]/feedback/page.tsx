import { api, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";
import { PublicCaseForm } from "@/components/PublicCaseForm";

export const metadata = { title: "Appeals and complaints" };

/**
 * One stable public address for appeals and complaints, for a website footer
 * or a certificate's small print. ISO 17021-1 §8.1.1 e) asks that the process
 * be public; §9.7 and §9.8 that anyone can use it.
 */
export default async function FeedbackPage({ params }: { params: Promise<{ body: string }> }) {
  const { slug } = await api<Data<AppointmentsService["publicBody"]>>(`/public/${(await params).body}`);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <p className="eyebrow">Appeals and complaints</p>
        <h1 className="page-title mt-2">Tell us what went wrong</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Anyone may complain about our work or about an organisation we certify, and any client may appeal a decision
          we made. We acknowledge every one, keep you informed, and give you a decision with its reasons. It is handled
          and decided by people who were not involved, and raising it will never count against you.
        </p>
      </header>
      <PublicCaseForm body={slug} />
    </div>
  );
}
