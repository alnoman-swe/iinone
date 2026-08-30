"use client";

import { useState } from "react";
import { createCycle } from "@/app/actions";
import { SCHEME_NAMES } from "@/lib/domain";

export function NewCycleForm() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        Add a lead
      </button>
    );
  }

  return (
    <div className="panel w-full max-w-xl">
      <div className="panel-head">
        <h2 className="eyebrow">New lead</h2>
        <button className="stamp hover:text-ink" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <form action={createCycle} className="grid gap-3 p-4 sm:grid-cols-2">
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
        <fieldset className="sm:col-span-2">
          <legend className="label">Standards of interest</legend>
          <div className="flex flex-wrap gap-3">
            {Object.entries(SCHEME_NAMES).map(([id, name]) => (
              <label key={id} className="flex items-center gap-1.5 text-[13px]">
                <input type="checkbox" name="standards" value={id} className="accent-pen-blue" />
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
