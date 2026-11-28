import { APPLICATION_KEY } from "./workflow.ts";
import type { Role } from "./domain.ts";

/**
 * Client portal authorisation, kept pure so it can be tested without a
 * database. The I/O half lives in `portal-server.ts`; nothing here touches
 * Prisma, cookies or the request.
 */

export type PortalActor = { roles: Role[]; organizationId: string | null };

export const isClient = (roles: Role[]) => roles.includes("CLIENT");

/** Anyone holding a role other than CLIENT is certification body staff. */
export const isStaff = (roles: Role[]) => roles.some((r) => r !== "CLIENT");

/**
 * The whole boundary in one predicate: a client sees their own organisation's
 * cycles and nothing else. A client with no organisation sees nothing, which is
 * the safe reading of a half-configured account.
 */
export function ownsCycle(actor: PortalActor, cycle: { organizationId: string }): boolean {
  return (
    isClient(actor.roles) &&
    actor.organizationId !== null &&
    actor.organizationId === cycle.organizationId
  );
}

/**
 * ISO 17021-1 §9.4.5 — the client proposes a correction and the certification
 * body verifies it. A client's response can therefore only ever carry a finding
 * to RESPONDED. CLOSED and VERIFIED belong to the auditor, so the status is
 * fixed here rather than read from the submitted form.
 */
export function clientFindingPatch(input: {
  correction: string;
  rootCause: string;
  correctiveAction: string;
}) {
  return {
    correction: input.correction,
    rootCause: input.rootCause,
    correctiveAction: input.correctiveAction,
    status: "RESPONDED",
    closedAt: null,
  } as const;
}

/**
 * Site count and headcount are inputs to the manday calculation. Approving an
 * APR freezes that calculation, so the basis it was computed from must stop
 * moving at the same moment.
 */
/**
 * The only template a client may fill in. Audit reports, review records and
 * everything else are the certification body's own documents.
 */
export const clientMayEditForm = (templateKey: string) => templateKey === APPLICATION_KEY;

export const sitesLocked = (aprs: { status: string }[]) =>
  aprs.some((a) => a.status === "APPROVED");

/** Only a proposal that has actually been issued can be decided, and only these two ways. */
export function clientProposalDecision(
  proposal: { status: string; validUntil?: Date | null },
  decision: string,
  now = new Date(),
): { status: "ACCEPTED" | "DECLINED" } | { error: string } {
  if (proposal.status !== "SENT") return { error: "This proposal is not awaiting your decision." };
  if (decision !== "ACCEPTED" && decision !== "DECLINED")
    return { error: "A proposal can only be accepted or declined." };
  // validUntil is a calendar day; it stands until that day is over wherever the client is.
  if (decision === "ACCEPTED" && proposal.validUntil && proposal.validUntil.getTime() + 38 * 3_600_000 < now.getTime())
    return { error: "This proposal has passed its validity date. Ask us for a new version to accept." };
  return { status: decision };
}

/**
 * A drawn signature is a few kilobytes of strokes. Kept under the API's 100 kB
 * JSON limit, so an oversized one gets this message rather than a bare 413.
 */
const MAX_SIGNATURE = 90_000;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

export type SignatureInput = { signerName?: string; signerTitle?: string; signature?: string; consent?: boolean };

/**
 * What an acceptance must carry to stand as an electronic signature: who
 * signed, a deliberate mark, and an explicit agreement to be bound. Declining
 * needs none of it.
 */
export function acceptanceSignature(
  input: SignatureInput,
): { signerName: string; signerTitle: string; signature: string } | { error: string } {
  const signerName = (input.signerName ?? "").trim().replace(/\s+/g, " ");
  const signerTitle = (input.signerTitle ?? "").trim().replace(/\s+/g, " ");
  const signature = input.signature ?? "";
  if (signerName.length < 2 || signerName.length > 120) return { error: "Type your full name to sign." };
  if (signerTitle.length > 120) return { error: "Keep your position under 120 characters." };
  if (!PNG_DATA_URL.test(signature) || signature.length > MAX_SIGNATURE)
    return { error: "Draw your signature in the box to sign." };
  if (input.consent !== true) return { error: "Confirm that you agree to be bound by this proposal." };
  return { signerName, signerTitle, signature };
}

export type PortalCycle = {
  state: string;
  forms: { templateKey: string; submittedAt: Date | null }[];
  proposals: { status: string }[];
  auditEvents: { findings: { status: string }[] }[];
};

/** A thing waiting on the client, and the portal section that resolves it. */
export type ClientTodo = { label: string; section: string; cta: string };

/**
 * What the certification body is waiting on from this client. Each item carries
 * where to go, so the overview can send someone straight to the screen that
 * clears it rather than describing the problem and leaving them to hunt.
 */
export function clientTodos(cycle: PortalCycle): ClientTodo[] {
  const todos: ClientTodo[] = [];

  // Only once sales has converted the lead: before that there is nothing to fill in.
  const application = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  if (cycle.state === "APPLICATION" && !application?.submittedAt)
    todos.push({
      label: "Complete and submit your application",
      section: "application",
      cta: "Continue",
    });

  if (cycle.proposals.some((p) => p.status === "SENT"))
    todos.push({ label: "Review the proposal we have issued", section: "", cta: "Review" });

  const open = cycle.auditEvents.flatMap((a) => a.findings).filter((f) => f.status === "OPEN").length;
  if (open > 0)
    todos.push({
      label: `Respond to ${open} open finding${open === 1 ? "" : "s"}`,
      section: "findings",
      cta: "Respond",
    });

  return todos;
}
