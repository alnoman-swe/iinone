import { visible, type Field, type FormData, type FormSchema } from "@iinone/core/forms";
import type { Issuer } from "@iinone/core/issuer";
import { Letterhead } from "@/components/Letterhead";
import { Prose } from "@/components/Prose";
import { fmtDate, fmtDateIn } from "@/components/ui";

/**
 * Renders any filled template as a document. There is no per-document layout
 * code anywhere in this product — add a template in the builder and it prints.
 */
export function DocumentView({
  schema,
  data,
  header,
  issuer,
  showHidden = false,
  signature,
}: {
  schema: FormSchema;
  data: FormData;
  header?: { title: string; reference: string; client: string; meta?: string };
  /** Omitted only by the template builder's preview, which issues nothing. */
  issuer?: Issuer;
  /** Builder preview: show every section and conditional question, answered or not. */
  showHidden?: boolean;
  /**
   * Who signed it off and under which template version. Present only on a
   * submitted record: a draft is not a document yet and says so instead.
   */
  /** `zone` is the reader's (actor.zone): `at` is the instant it was signed. */
  signature?: { by: string; at: Date | string | null; version: string; zone: string };
}) {
  const labelOf = (id: string) =>
    schema.sections.flatMap((s) => s.fields).find((f) => f.id === id)?.label ?? id;

  return (
    <article className="panel mx-auto max-w-[860px] px-10 py-10">
      {header && (
        <header className="flex items-start justify-between border-b-2 border-ink pb-5">
          {issuer ? <Letterhead issuer={issuer} /> : <div />}
          <div className="text-right">
            <div className="eyebrow">{header.title}</div>
            <div className="num text-sm">{header.reference}</div>
            <div className="stamp mt-1">{header.client}</div>
            {header.meta && <div className="stamp">{header.meta}</div>}
          </div>
        </header>
      )}

      {schema.sections.map((section) => {
        const fields = section.fields.filter((f) => showHidden || visible(f, data));
        if (fields.length === 0 && !showHidden) return null;

        return (
          <section key={section.id} className="mt-8 first:mt-6">
            <h2 className="break-after-avoid border-b border-outline-variant pb-1 text-base font-medium">
              {section.title}
            </h2>
            {section.intro && <p className="mt-2 text-sm text-muted">{section.intro}</p>}
            <div className="mt-3 space-y-4">
              {fields.map((f) => (
                <div key={f.id} className="break-inside-avoid">
                  <DocumentField field={f} value={data[f.id]} />
                  {showHidden && f.visibleWhen && (
                    <p className="stamp mt-1 text-pen-blue">
                      Only shown when “{labelOf(f.visibleWhen.field)}” is{" "}
                      {(f.visibleWhen.in ?? []).join(" or ") || "answered"}
                    </p>
                  )}
                </div>
              ))}
              {fields.length === 0 && <p className="text-sm text-faint">No questions yet.</p>}
            </div>
          </section>
        );
      })}

      {signature && (
        <footer className="mt-10 flex flex-wrap items-baseline justify-between gap-3 border-t-2 border-ink pt-4">
          {signature.at ? (
            <>
              <div>
                <div className="eyebrow">Submitted by</div>
                <div className="mt-0.5 text-sm font-medium">{signature.by || "—"}</div>
              </div>
              <div className="text-right">
                <div className="eyebrow">On</div>
                <div className="num mt-0.5 text-sm">{fmtDateIn(signature.at, signature.zone)}</div>
              </div>
              <div className="stamp w-full">
                Completed under template v{signature.version}. Rendered from the wording in force at
                submission; later changes to the template do not alter this record.
              </div>
            </>
          ) : (
            <div className="stamp">Draft — not yet submitted. Follows template v{signature.version}.</div>
          )}
        </footer>
      )}
    </article>
  );
}

function DocumentField({ field: f, value }: { field: Field; value: unknown }) {
  if (f.type === "static") {
    return (
      <div className="border-l-2 border-outline-variant pl-3 text-sm italic text-muted">{f.body}</div>
    );
  }

  if (f.type === "table") {
    const rows = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
    return (
      <div>
        <div className="eyebrow mb-1.5">{f.label}</div>
        {rows.length === 0 ? (
          <p className="text-sm text-faint">Not completed.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl bg-surface-container-low">
            <table className="data">
              <thead>
                <tr>
                  {f.columns?.map((c) => (
                    <th scope="col" key={c.id}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {f.columns?.map((c) => (
                      <td key={c.id} className={c.type === "text" ? "font-sans" : ""}>
                        {c.type === "date"
                          ? fmtDate(row[c.id] as string)
                          : String(row[c.id] ?? "—")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (f.type === "richtext") {
    return (
      <div>
        <div className="eyebrow mb-1">{f.label}</div>
        <Prose text={String(value ?? "")} />
      </div>
    );
  }

  const display =
    f.type === "boolean"
      ? value === true
        ? "Confirmed"
        : "Not confirmed"
      : f.type === "date"
        ? fmtDate(value as string)
        : Array.isArray(value)
          ? value.join(", ")
          : value === undefined || value === null || value === ""
            ? "—"
            : String(value);

  const long = f.type === "textarea";

  return (
    <div className={long ? "" : "grid grid-cols-[minmax(160px,34%)_1fr] gap-4"}>
      <div className="eyebrow pt-0.5">{f.label}</div>
      <div className={`text-sm leading-relaxed ${display === "—" ? "text-faint" : ""}`}>
        {long ? <p className="mt-1 whitespace-pre-line">{display}</p> : display}
        {f.unit && display !== "—" && <span className="ml-1 text-muted">{f.unit}</span>}
      </div>
    </div>
  );
}
