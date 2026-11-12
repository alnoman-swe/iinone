"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "@/components/icons";
import { createCycle } from "@/app/actions";
import { SCHEME_NAMES } from "@iinone/core/domain";
import { Req } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";

/**
 * Adding a lead is a modal errand: you are not reading the board while you do
 * it. Same drawer the board uses for editing a lead, so creating and editing
 * land on the same surface instead of the page reflowing around a form.
 */
export function NewCycleForm({ returnTo, trigger = "btn" }: { returnTo?: string; trigger?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button className={trigger} type="button" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Add a lead
      </button>

      <dialog ref={ref} onClose={() => setOpen(false)} className="sheet" aria-labelledby="new-lead-title">
        <ActionForm action={createCycle} className="flex h-full flex-col">
          {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}

          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Business development</p>
              <h2 id="new-lead-title" className="mt-0.5 text-xl font-semibold tracking-tight">New lead</h2>
              <p className="mt-0.5 text-xs text-muted">
                Lands in the first column of the board. Only the name is required.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div>
              <label className="label" htmlFor="name">
                Registered name
                <Req />
              </label>
              <input id="name" name="name" className="input" required autoFocus />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="sector">
                  Sector
                </label>
                <input id="sector" name="sector" className="input" />
              </div>
              <div>
                <label className="label" htmlFor="country">
                  Country
                </label>
                <input id="country" name="country" className="input" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="contactName">
                  Contact
                </label>
                <input id="contactName" name="contactName" className="input" />
              </div>
              <div>
                <label className="label" htmlFor="contactEmail">
                  Contact email
                </label>
                <input id="contactEmail" name="contactEmail" type="email" className="input" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="estimatedValue">
                  Estimated value
                </label>
                <input
                  id="estimatedValue"
                  name="estimatedValue"
                  type="number"
                  min={0}
                  className="input"
                />
              </div>
              <div>
                <label className="label" htmlFor="employees">
                  Employees
                </label>
                <input
                  id="employees"
                  name="employees"
                  type="number"
                  min={1}
                  defaultValue={50}
                  className="input"
                />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="source">
                Where it came from
              </label>
              <input
                id="source"
                name="source"
                className="input"
                placeholder="Referral, tender, website"
              />
            </div>

            <div className="grid grid-cols-[1fr_10rem] gap-3">
              <div>
                <label className="label" htmlFor="nextAction">
                  Next action
                </label>
                <input
                  id="nextAction"
                  name="nextAction"
                  className="input"
                  placeholder="Send the application pack"
                />
              </div>
              <div>
                <label className="label" htmlFor="nextActionAt">
                  By
                </label>
                <input id="nextActionAt" name="nextActionAt" type="date" className="input" />
              </div>
            </div>

            <fieldset>
              <legend className="label">Standards of interest</legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {Object.entries(SCHEME_NAMES).map(([id, name]) => (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-primary/10"
                  >
                    <input
                      type="checkbox"
                      name="standards"
                      value={id}
                      className="accent-primary"
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <footer className="flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
            <Submit busyText="Creating…">Create lead</Submit>
            <button className="btn btn-quiet" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </footer>
        </ActionForm>
      </dialog>
    </>
  );
}
