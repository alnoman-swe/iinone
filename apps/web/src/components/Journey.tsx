import { Check } from "@/components/icons";
import { MAIN_PATH, STATES, type State } from "@iinone/core/domain";
import { fmtDateIn } from "@/components/ui";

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

/** `zone` is the reader's (actor.zone): a stage's date is the instant it was reached. */
export function Journey({ state, reached: dates = {}, zone }: { state: string; reached?: Reached; zone: string }) {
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
                <span aria-hidden className="absolute left-[0.6875rem] top-6 h-full w-px bg-outline-variant">
                  {done && (
                    <span
                      className="rail-draw absolute inset-0 bg-forest-600"
                      style={{ "--i": i } as React.CSSProperties}
                    />
                  )}
                </span>
              )}

              <span
                aria-hidden
                className={`relative z-10 mt-0.5 flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-semibold ${
                  current
                    ? "journey-now border-transparent bg-primary text-on-primary"
                    : done
                      ? "border-transparent bg-forest-600 text-white"
                      : "border-outline-variant bg-surface text-faint"
                }`}
              >
                {done ? <Check size={12} /> : i + 1}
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
                    <span className="num ml-auto text-xs font-normal text-muted">{fmtDateIn(when, zone)}</span>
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
 * The journey as one line: a meter that fills to where you are, each stage
 * lighting as the fill passes it. The overview's hero — the answer to "where
 * am I" before anything else on the page is read.
 */
export function JourneyMeter({ state }: { state: string }) {
  const { here, aside, reached } = position(state);
  const last = MAIN_PATH.length - 1;
  const at = here >= 0 ? here : Math.max(0, Math.min(reached, last));
  const stage = here >= 0 ? MAIN_PATH[here] : undefined;
  const waiting = stage && WAITING_ON[stage];
  // Reaching the last stage is finishing it: certified reads as complete.
  const done = here === last ? MAIN_PATH.length : Math.max(0, Math.min(reached, MAIN_PATH.length));

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <p className="text-sm font-medium text-muted">
            {aside ? "Certification cycle" : `Stage ${at + 1} of ${MAIN_PATH.length}`}
          </p>
          <h2 className="mt-1 font-display text-[1.75rem] font-semibold leading-tight tracking-tight">
            {STATES[state as State] ?? state}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{aside ?? (stage && MEANING[stage])}</p>
        </div>
        {waiting && (
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${
              waiting === "you" ? "bg-wash-amber text-pen-amber" : "bg-primary-wash text-primary"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${waiting === "you" ? "bg-pen-amber" : "bg-primary"}`} aria-hidden />
            {waiting === "you" ? "Waiting on you" : "With us"}
          </span>
        )}
      </div>

      <div
        className="meter mt-8"
        role="progressbar"
        aria-label="Certification progress"
        aria-valuemin={0}
        aria-valuemax={MAIN_PATH.length}
        aria-valuenow={done}
        aria-valuetext={`${done} of ${MAIN_PATH.length} stages complete`}
        style={{ "--to": `${(at / last) * 100}%`, "--dur": `${at * 110}ms` } as React.CSSProperties}
      >
        <span className="meter-fill" />
        {MAIN_PATH.map((s, i) => (
          <span
            key={s}
            className="meter-dot"
            title={STATES[s]}
            data-state={i === here ? "current" : i < reached ? "done" : "todo"}
            style={{ left: `${(i / last) * 100}%`, "--i": i } as React.CSSProperties}
          />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <span>
          {at < last ? (
            <>
              Next: <span className="font-medium text-ink">{STATES[MAIN_PATH[at + 1]]}</span>
            </>
          ) : (
            "Every stage complete"
          )}
        </span>
        <span className="num">
          {done} of {MAIN_PATH.length} complete
        </span>
      </div>
    </div>
  );
}

/**
 * The same journey as a horizontal strip for the staff record header: every
 * stage named, the date it was reached under it. Replaces a bar of anonymous
 * segments whose meaning lived in a tooltip.
 */
export function Stepper({ state, reached: dates = {}, zone }: { state: string; reached?: Reached; zone: string }) {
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
                {when && (done || current) ? fmtDateIn(when, zone) : " "}
              </div>
            </li>
          );
        })}
      </ol>
      {aside && <p className="mt-1 text-xs text-muted">{aside}</p>}
    </div>
  );
}
