import { resetPrototype } from "@/app/auth-actions";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { ActionForm } from "@/components/ActionForm";

/** Throws away every change and re-seeds the demo data. Renders only under `next dev`. */
export function DevReset({ className = "mt-4" }: { className?: string }) {
  if (process.env.NODE_ENV !== "development") return null;
  return (
    <ActionForm action={resetPrototype} className={className}>
      <ConfirmSubmit
        className="btn btn-sm btn-quiet w-full"
        message="Reset all prototype data to the seed? Every change is lost and you will be signed out."
      >
        Reset prototype data
      </ConfirmSubmit>
    </ActionForm>
  );
}
