import { SetPasswordForm } from "@/components/AuthForms";

export const metadata = { title: "Set your password" };

/**
 * Where an invite or a reset link lands. The token is checked when the form is
 * posted, not here: rendering the page must not consume it, and a stale link
 * gets its answer beside the button rather than a dead page.
 */
export default async function SetPasswordPage({ params }: PageProps<"/set-password/[token]">) {
  const { token } = await params;

  return (
    <div>
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight">Choose a password</h1>
      <p className="mt-2 text-sm text-muted">You will be signed in straight after.</p>
      <div className="mt-8">
        <SetPasswordForm token={token} />
      </div>
    </div>
  );
}
