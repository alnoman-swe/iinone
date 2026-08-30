"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { createCycle } from "@/app/actions";
import { SCHEME_NAMES } from "@/lib/domain";

export function NewCycleForm({ returnTo, trigger = "btn" }: { returnTo?: string; trigger?: string }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className={trigger} onClick={() => setOpen(true)}>
        <Plus size={16} strokeWidth={3} aria-hidden />
        Add a lead
      </button>
    );
  }

  return (
    <div className="w-full max-w-xl rounded-xl bg-surface-container shadow-lg">
      <div className="panel-head">
        <h2 className="panel-title">New lead</h2>
        <button
          className="-mr-2 rounded-full px-4 py-2 text-sm font-medium text-primary transition-colors duration-200 ease-[cubic-bezier(0.2,0,0,1)] hover:bg-primary/10 active:scale-95"
          onClick={() => setOpen(false)}
        >
          Close
        </button>
      </div>
      <form action={createCycle} className="grid gap-5 px-7 pb-7 sm:grid-cols-2">
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="name">
            Registered name
          </label>
          <input id="name" name="name" className="input" required autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="country">
            Country
          </label>
          <input id="country" name="country" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="sector">
            Sector
          </label>
          <input id="sector" name="sector" className="input" />
        </div>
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
        <div>
          <label className="label" htmlFor="employees">
            Employees
          </label>
          <input id="employees" name="employees" type="number" min={1} defaultValue={50} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="estimatedValue">
            Estimated value
          </label>
          <input id="estimatedValue" name="estimatedValue" type="number" min={0} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="source">
            Where it came from
          </label>
          <input id="source" name="source" className="input" placeholder="Referral, tender, website" />
        </div>
        <div className="grid grid-cols-[1fr_140px] gap-3 sm:col-span-2">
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
        <fieldset className="sm:col-span-2">
          <legend className="label">Standards of interest</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {Object.entries(SCHEME_NAMES).map(([id, name]) => (
              <label key={id} className="flex cursor-pointer items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm transition-colors duration-200 ease-[cubic-bezier(0.2,0,0,1)] hover:bg-primary/10">
                <input type="checkbox" name="standards" value={id} className="accent-primary" />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="sm:col-span-2">
          <button className="btn" type="submit">
            Create lead
          </button>
        </div>
      </form>
    </div>
  );
}
