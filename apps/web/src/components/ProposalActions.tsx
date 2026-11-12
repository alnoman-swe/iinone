"use client";

import { useState, useTransition } from "react";
import { createProposal, setProposalStatus } from "@/app/actions";
import { useToast } from "@/components/Toast";
import { useAction } from "@/components/ActionForm";
import { Spinner } from "@/components/ui";

export function ProposalActions({
  cycleId,
  proposal,
}: {
  cycleId: string;
  proposal: { id: string; status: string } | null;
}) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const { confirm, notify } = useToast();
  const act = useAction();

  const run = (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    start(async () => {
      if (await act(fn)) notify(done);
      setBusy(null);
    });
  };
  const spin = (key: string) => busy === key && <Spinner />;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn btn-quiet" disabled={pending} onClick={() => run("draft", () => createProposal(cycleId), proposal ? "New version drafted" : "Proposal drafted")}>
        {spin("draft")}
        {proposal ? "New version" : "Draft proposal"}
      </button>

      {proposal?.status === "DRAFT" && (
        <button className="btn" disabled={pending} onClick={() => run("sent", () => setProposalStatus(proposal.id, "SENT"), "Marked as sent")}>
          {spin("sent")}
          Mark as sent
        </button>
      )}
      {proposal?.status === "SENT" && (
        <>
          <button className="btn" disabled={pending} onClick={() => run("accepted", () => setProposalStatus(proposal.id, "ACCEPTED"), "Recorded as accepted")}>
            {spin("accepted")}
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
                run("declined", () => setProposalStatus(proposal.id, "DECLINED"), "Recorded as declined");
            }}
          >
            {spin("declined")}
            Client declined
          </button>
        </>
      )}

      <button className="btn btn-quiet" onClick={() => window.print()}>
        Print / save PDF
      </button>

    </div>
  );
}
