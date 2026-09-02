import type { ReactNode } from "react";

/**
 * The settings screens are forty inputs wearing the same clothes. These three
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
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        step={step}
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
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {hint && <p className="help mt-0.5">{hint}</p>}
      </div>
      <div className={`grid grid-cols-1 gap-4 ${grid}`}>{children}</div>
    </section>
  );
}

/**
 * Save always sits at the foot of the panel, on the right, on every settings
 * screen — so the button never moves as you go between them.
 */
export function SaveBar({ children, note }: { children?: ReactNode; note?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant px-6 py-4">
      {note && <p className="mr-auto max-w-prose text-xs text-muted">{note}</p>}
      {children}
      <button type="submit" className="btn">
        Save changes
      </button>
    </div>
  );
}
