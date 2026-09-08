import { Check } from "lucide-react";
import { MAIN_PATH, STATES, type State } from "@/lib/domain";
import { fmtDate } from "@/components/ui";

/**
 * The certification journey, in the client's own words.
 *
 * This is the one thing a client actually wants to know — where am I, and what
 * happens next — so it is the hero of the portal overview rather than a
 * progress bar with a percentage. The stages are a genuine ordered sequence
 * (MAIN_PATH), which is what earns the numbering. Dates come from the
 * append-only log, so a stage shows when it was actually reached.
 */
const MEANING: Record<string, string> = {
  LEAD: "We have your enquiry and are opening your file.",
  APPLICATION: "You tell us about your organisation so we can size the audit.",
  APPLICATION_REVIEW: "We check your application is complete and in our scope.",
  APR: "We calculate your audit days and build the three-year programme.",
  PROPOSAL: "We send you the programme and the fees for your agreement.",
  CONTRACTED: "Agreement in place. We schedule your first audit with you.",
  STAGE1: "A readiness review: is your management system ready to be audited.",
  STAGE2: "The full assessment against the standard, on site.",
  TECHNICAL_REVIEW: "An independent reviewer checks the audit before any decision.",
  DECISION: "Someone independent of the audit decides on certification.",
  CERTIFIED: "Certified. Surveillance audits keep the certificate live.",
};

/** Who the stage is waiting on. Tells a client whether the ball is in their court. */
const WAITING_ON: Partial<Record<State, "you" | "us">> = {
  APPLICATION: "you",
  PROPOSAL: "you",
  APPLICATION_REVIEW: "us",
  APR: "us",
  CONTRACTED: "us",
  STAGE1: "us",
  STAGE2: "us",
  TECHNICAL_REVIEW: "us",
  DECISION: "us",
};

/** States that sit outside the main path — shown as where you are, not a step. */
const ASIDE: Record<string, string> = {
  SURVEILLANCE: "Your certificate is live. We are carrying out a surveillance audit.",
  RECERTIFICATION: "Your three-year cycle is ending. We are reassessing for a new certificate.",
  SUSPENDED: "Your certificate is suspended. Talk to us about what is needed to restore it.",
  WITHDRAWN: "Your certificate has been withdrawn.",
  REFUSED: "This application was not taken forward.",
};

export type Reached = Partial<Record<State, Date | string>>;

/** Where on the main path a state sits, and how far the history runs. */
function position(state: string) {
  const here = MAIN_PATH.indexOf(state as State);
  const aside = ASIDE[state];
  // Off-path states still have a history: everything up to CERTIFIED is done.
  const reached = here >= 0 ? here : aside && state !== "REFUSED" ? MAIN_PATH.length : -1;
  return { here, aside, reached };
}

export function Journey({ state, reached: dates = {} }: { state: string; reached?: Reached }) {
  const { here, aside, reached } = position(state);

  return (
    <div>
      {aside && (
        <p className="mb-5 rounded-lg border-l-2 border-l-mint-300 bg-surface-container px-4 py-3 text-sm">
          {aside}
        </p>
      )}

      <ol className="relative">
        {MAIN_PATH.map((stage, i) => {
          const done = i < reached;
          const current = i === here;
          const when = dates[stage];
          const waiting = current ? WAITING_ON[stage] : undefined;

          return (
            <li key={stage} className="relative flex gap-4 pb-5 last:pb-0">
              {/* The rail. Drawn per-item so it stops cleanly at the last marker. */}
              {i < MAIN_PATH.length - 1 && (
                <span
                  aria-hidden
                  className={`absolute left-[0.6875rem] top-6 h-full w-px ${
                    done ? "bg-mint-300" : "bg-outline-variant"
                  }`}
                />
              )}

              <span
                aria-hidden
                className={`relative z-10 mt-0.5 flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-semibold ${
                  current
                    ? "border-transparent bg-spine text-white shadow-[0_0_0_3px_var(--color-mint-300)]"
                    : done
                      ? "border-transparent bg-mint-300 text-spine"
                      : "border-outline-variant bg-surface text-faint"
                }`}
              >
                {done ? <Check size={12} strokeWidth={3} /> : i + 1}
              </span>

              <div className="min-w-0 flex-1 pt-px">
                <p
                  className={`flex flex-wrap items-baseline gap-x-2 text-sm leading-tight ${
                    current ? "font-semibold text-ink" : done ? "text-ink" : "text-faint"
                  }`}
                >
                  <span>{STATES[stage]}</span>
                  {current && (
                    <span className="align-middle text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-pen-green">
                      You are here
                    </span>
                  )}
                  {when && (done || current) && (
                    <span className="num ml-auto text-xs font-normal text-muted">{fmtDate(when)}</span>
                  )}
                </p>
                {(current || (!done && i === here + 1)) && (
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {MEANING[stage]}
                    {waiting && (
                      <span className={`ml-1.5 font-medium ${waiting === "you" ? "text-pen-amber" : "text-muted"}`}>
                        {waiting === "you" ? "Waiting on you." : "With us."}
                      </span>
                    )}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * The same journey as a horizontal strip for the staff record header: every
 * stage named, the date it was reached under it. Replaces a bar of anonymous
 * segments whose meaning lived in a tooltip.
 */
export function Stepper({ state, reached: dates = {} }: { state: string; reached?: Reached }) {
  const { here, aside, reached } = position(state);

  return (
    <div>
      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Lifecycle">
        {MAIN_PATH.map((stage, i) => {
          const done = i < reached;
          const current = i === here;
          const when = dates[stage];
          return (
            <li
              key={stage}
              className="min-w-[5.5rem] flex-1"
              aria-current={current ? "step" : undefined}
              title={STATES[stage]}
            >
              <div
                className={`h-1.5 rounded-xs transition-colors duration-200 ${
                  done ? "bg-forest-600" : current ? "bg-primary" : "bg-charcoal-200"
                }`}
              />
              <div
                className={`mt-1.5 truncate text-[0.6875rem] leading-tight ${
                  current ? "font-semibold text-ink" : done ? "text-on-surface-variant" : "text-faint"
                }`}
              >
                {STATES[stage]}
              </div>
              <div className="num text-[0.6875rem] text-faint">
                {when && (done || current) ? fmtDate(when) : " "}
              </div>
            </li>
          );
        })}
      </ol>
      {aside && <p className="mt-1 text-xs text-muted">{aside}</p>}
    </div>
  );
}
