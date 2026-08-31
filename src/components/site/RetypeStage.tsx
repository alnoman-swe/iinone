"use client";

import { useEffect, useState } from "react";
import { Award, ClipboardList, FileSpreadsheet, FileText, ReceiptText } from "lucide-react";

/*
  The front door's whole argument, as one control.

  A certification body records the same fact — how many people work at the
  client — in five separate documents. Flip the switch and watch the five
  documents stop being five documents.

  Both states render the same five cards; only `left`, `top`, `rotate` and the
  provenance line change, so the browser tweens between the pile and the spine
  instead of swapping one picture for another. That transition IS the pitch.
*/

type Doc = {
  title: string;
  Icon: typeof FileText;
  /** What this document says the headcount is, when it was keyed by hand. */
  keyed: string;
  hand: string;
  /** What goes wrong downstream when this copy is the one that drifted. */
  cost?: string;
  loose: { left: number; top: number; rotate: number };
  filed: { top: number };
};

const DOCS: Doc[] = [
  {
    title: "Application form",
    Icon: ClipboardList,
    keyed: "240",
    hand: "Keyed by Business Development",
    loose: { left: 0, top: 0, rotate: -5 },
    filed: { top: 0 },
  },
  {
    title: "Audit programme (APR)",
    Icon: FileSpreadsheet,
    keyed: "240",
    hand: "Re-keyed into the manday sheet",
    loose: { left: 40, top: 17, rotate: 4 },
    filed: { top: 18 },
  },
  {
    title: "Proposal",
    Icon: ReceiptText,
    keyed: "24",
    hand: "Re-keyed from the sheet",
    cost: "Quoted 3 days. The audit needs 12.",
    loose: { left: 4, top: 34, rotate: -3 },
    filed: { top: 36 },
  },
  {
    title: "Stage 2 audit report",
    Icon: FileText,
    keyed: "240",
    hand: "Copied from last year's report",
    loose: { left: 38, top: 51, rotate: 5 },
    filed: { top: 54 },
  },
  {
    title: "Certificate annex",
    Icon: Award,
    keyed: "260",
    hand: "Typed from the old certificate",
    cost: "Annex contradicts the audit report.",
    loose: { left: 2, top: 69, rotate: -2 },
    filed: { top: 72 },
  },
];

const TRUTH = "240";

export function RetypeStage() {
  const [filed, setFiled] = useState(false);
  const [touched, setTouched] = useState(false);

  /*
    Play the flip once, unprompted, so a visitor who never touches anything
    still sees the point. After that the control is theirs.
  */
  useEffect(() => {
    if (touched) return;
    const t = setTimeout(() => setFiled(true), 3400);
    return () => clearTimeout(t);
  }, [touched]);

  const flip = (next: boolean) => {
    setTouched(true);
    setFiled(next);
  };

  const wrong = DOCS.filter((d) => d.keyed !== TRUTH).length;

  return (
    <div className="panel relative overflow-hidden">
      {/* The one true fact, stated once, at the top of the record. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-outline-variant bg-charcoal-25 px-5 py-3.5">
        <span className="site-eyebrow text-forest-800">Client record</span>
        <span className="font-display text-sm font-semibold text-ink">Acme Foods Ltd</span>
        <span className="site-clause ml-auto text-muted">
          effective employees{" "}
          <span className="rounded-xs bg-secondary-container px-1.5 py-0.5 font-semibold text-forest-900">
            {TRUTH}
          </span>
        </span>
      </div>

      <div className="relative h-[28rem] px-4 py-4 sm:h-[27rem] sm:px-6">
        {/*
          The spine. Only present once the documents are filed — it is the
          thing the pile does not have.
        */}
        <div
          className="pointer-events-none absolute bottom-6 left-9 top-4 w-px bg-forest-300 transition-[opacity,transform] duration-500"
          style={{ opacity: filed ? 1 : 0, transform: `scaleY(${filed ? 1 : 0})`, transformOrigin: "top" }}
          aria-hidden
        />

        {DOCS.map((doc, i) => {
          const drifted = !filed && doc.keyed !== TRUTH;
          const value = filed ? TRUTH : doc.keyed;

          return (
            <article
              key={doc.title}
              className={`absolute flex h-[4.5rem] flex-col justify-center gap-1 rounded-xl border px-3.5 transition-all duration-[650ms] ${
                filed ? "shadow-sm" : "shadow-md"
              } ${
                drifted
                  ? "border-error bg-error-container"
                  : filed
                    ? "border-forest-300 bg-surface-container"
                    : "border-outline-variant bg-surface-container"
              }`}
              style={{
                left: filed ? "3.25rem" : `${doc.loose.left}%`,
                top: filed ? `${doc.filed.top}%` : `${doc.loose.top}%`,
                width: filed ? "calc(100% - 4.5rem)" : "56%",
                transform: `rotate(${filed ? 0 : doc.loose.rotate}deg)`,
                zIndex: drifted ? 20 : 10 - i,
                transitionTimingFunction: "cubic-bezier(0.34, 1.2, 0.64, 1)",
                transitionDelay: `${i * 60}ms`,
              }}
            >
              {/* Tick joining the sheet to the spine. */}
              <span
                className="absolute -left-4 top-1/2 h-px w-4 bg-forest-300 transition-opacity duration-300"
                style={{ opacity: filed ? 1 : 0, transitionDelay: `${300 + i * 60}ms` }}
                aria-hidden
              />

              <div className="flex items-center gap-2">
                <doc.Icon
                  size={14}
                  strokeWidth={2.2}
                  className={drifted ? "shrink-0 text-error" : "shrink-0 text-muted"}
                  aria-hidden
                />
                <h3 className="truncate font-display text-[0.8125rem] font-semibold text-ink">
                  {doc.title}
                </h3>
                <span
                  className="site-clause ml-auto shrink-0 rounded-xs px-1.5 py-0.5 font-semibold"
                  style={
                    drifted
                      ? { background: "var(--color-error)", color: "#fff" }
                      : filed
                        ? { background: "var(--color-secondary-container)", color: "var(--color-forest-900)" }
                        : { background: "var(--color-charcoal-100)", color: "var(--color-charcoal-700)" }
                  }
                >
                  {value}
                  {!filed && <span className="site-caret ml-0.5">|</span>}
                </span>
              </div>

              <p
                className={`site-clause truncate ${drifted ? "text-pen-red" : filed ? "text-pen-green" : "text-muted"}`}
              >
                {filed ? "derived · client record" : (doc.cost ?? doc.hand)}
              </p>
            </article>
          );
        })}
      </div>

      {/* The tally, and the switch that changes it. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-outline-variant bg-charcoal-25 px-5 py-4">
        <Tally label="Places to key it" from="5" to="1" filed={filed} />
        <Tally label="Copies that disagree" from={String(wrong)} to="0" filed={filed} alert />
        <Tally label="Change of scope costs" from="5 edits" to="1 edit" filed={filed} />

        <div
          className="ml-auto inline-flex rounded-lg border border-outline-variant bg-surface-container p-1"
          role="group"
          aria-label="Compare how the documents are produced"
        >
          {[
            [false, "Word & spreadsheets"],
            [true, "IINONE"],
          ].map(([on, label]) => (
            <button
              key={String(on)}
              type="button"
              onClick={() => flip(on as boolean)}
              aria-pressed={filed === on}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
                filed === on
                  ? "bg-primary text-on-primary"
                  : "text-muted hover:bg-charcoal-100 hover:text-ink"
              }`}
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Tally({
  label,
  from,
  to,
  filed,
  alert,
}: {
  label: string;
  from: string;
  to: string;
  filed: boolean;
  alert?: boolean;
}) {
  return (
    <div>
      <div className="site-eyebrow text-muted">{label}</div>
      <div
        className={`num mt-0.5 font-display text-lg font-semibold transition-colors duration-300 ${
          filed ? "text-forest-800" : alert ? "text-error" : "text-ink"
        }`}
      >
        {filed ? to : from}
      </div>
    </div>
  );
}
