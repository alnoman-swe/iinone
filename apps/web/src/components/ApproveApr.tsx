"use client";

import { useTransition } from "react";
import { approveApr } from "@/app/actions";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

export function ApproveApr({ aprId }: { aprId: string }) {
  const [pending, start] = useTransition();
  const run = useAction();
  const { notify, confirm } = useToast();

  return (
    <button
      className="btn btn-sm"
      disabled={pending}
      aria-busy={pending}
      onClick={async () => {
        const ok = await confirm("Approve this audit programme? Sites and mandays are locked once it is approved.", {
          confirmLabel: "Approve",
        });
        if (!ok) return;
        start(async () => {
          if (await run(() => approveApr(aprId))) notify("Programme approved");
        });
      }}
    >
      {pending && <Spinner />}
      {pending ? "Approving…" : "Approve programme"}
    </button>
  );
}
