"use client";

import { useState, useTransition } from "react";
import { createProposal, setProposalStatus } from "@/app/actions";
import { useToast } from "@/components/Toast";

export function ProposalActions({
  cycleId,
  proposal,
}: {
  cycleId: string;
  proposal: { id: string; status: string } | null;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { confirm } = useToast();

  const run = (fn: () => Promise<{ error?: string } | void>) =>
    start(async () => {
      const result = await fn();
      setError((result && "error" in result ? result.error : null) ?? null);
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn btn-quiet" disabled={pending} onClick={() => run(() => createProposal(cycleId))}>
        {proposal ? "New version" : "Draft proposal"}
      </button>

      {proposal?.status === "DRAFT" && (
        <button className="btn" disabled={pending} onClick={() => run(() => setProposalStatus(proposal.id, "SENT"))}>
          Mark as sent
        </button>
      )}
      {proposal?.status === "SENT" && (
        <>
          <button className="btn" disabled={pending} onClick={() => run(() => setProposalStatus(proposal.id, "ACCEPTED"))}>
            Client accepted
          </button>
          <button
            className="btn btn-danger"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm("Record that the client declined this proposal?", {
                  tone: "danger",
                  confirmLabel: "Record decline",
                })
              )
                run(() => setProposalStatus(proposal.id, "DECLINED"));
            }}
          >
            Client declined
          </button>
        </>
      )}

      <button className="btn btn-quiet" onClick={() => window.print()}>
        Print / save PDF
      </button>

      {error && <span role="alert" className="text-xs text-pen-red">{error}</span>}
    </div>
  );
}
