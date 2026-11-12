import type { ReactNode } from "react";
import { Req } from "@/components/ui";

/**
 * The settings screens are forty inputs wearing the same clothes. These
 * exist so a field is declared once rather than four lines of label/input/help
 * copied down every page; nothing here is a new visual idea, they compose the
 * `.label`, `.input` and `.help` classes the rest of the product already uses.
 */

export function Text({
  name,
  label,
  help,
  defaultValue,
  type = "text",
  required,
  placeholder,
  step,
  min,
  className = "",
}: {
  name: string;
  label: string;
  help?: string;
  defaultValue?: string | number | null;
  type?: string;
  required?: boolean;
  placeholder?: string;
  step?: string;
  min?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>
        {label}
        {required && <Req />}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        step={step}
        min={min}
        required={required}
        placeholder={placeholder}
        defaultValue={defaultValue ?? ""}
        className={`input ${type === "number" ? "num" : ""}`}
      />
      {help && <p className="help">{help}</p>}
    </div>
  );
}

export function Area({
  name,
  label,
  help,
  defaultValue,
  rows = 3,
}: {
  name: string;
  label: string;
  help?: string;
  defaultValue?: string | null;
  rows?: number;
}) {
  return (
    <div>
      <label className="label" htmlFor={name}>
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        rows={rows}
        defaultValue={defaultValue ?? ""}
        className="input"
      />
      {help && <p className="help">{help}</p>}
    </div>
  );
}

/** A native select. Same clothes as `Text`, so a settings row is still one line. */
export function Choice({
  name,
  label,
  help,
  defaultValue,
  options,
  className = "",
}: {
  name: string;
  label: string;
  help?: string;
  defaultValue?: string | null;
  /** `[value, label]`. A blank value is the "inherit" option where one exists. */
  options: [string, string][];
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>
        {label}
      </label>
      <select id={name} name={name} defaultValue={defaultValue ?? ""} className="input">
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {help && <p className="help">{help}</p>}
    </div>
  );
}

/** A titled band of fields inside a panel. */
export function Group({
  title,
  hint,
  children,
  cols = 2,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  cols?: 1 | 2 | 3;
}) {
  const grid = { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" }[cols];
  return (
    <section className="space-y-4 border-t border-outline-variant pt-6 first-of-type:border-t-0 first-of-type:pt-0">
      <div>
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {hint && <p className="help mt-0.5">{hint}</p>}
      </div>
      <div className={`grid grid-cols-1 gap-4 ${grid}`}>{children}</div>
    </section>
  );
}

/** A grid of checkboxes posting one value per tick under `name`. */
export function Checks({
  name,
  legend,
  options,
  checked = [],
  help,
}: {
  name: string;
  legend: string;
  options: [string, string][];
  checked?: string[];
  help?: string;
}) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map(([value, text]) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-outline-variant px-3 py-2.5 text-sm transition-colors hover:bg-surface-container-low has-[:checked]:border-primary/40 has-[:checked]:bg-secondary-container/50"
          >
            <input type="checkbox" name={name} value={value} defaultChecked={checked.includes(value)} className="accent-primary" />
            {text}
          </label>
        ))}
      </div>
      {help && <p className="help mt-1.5">{help}</p>}
    </fieldset>
  );
}
