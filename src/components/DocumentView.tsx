import { visible, type Field, type FormData, type FormSchema } from "@/lib/forms";
import { Prose } from "@/components/Prose";
import { fmtDate } from "@/components/ui";

/**
 * Renders any filled template as a document. There is no per-document layout
 * code anywhere in this product — add a template in the builder and it prints.
 */
export function DocumentView({
  schema,
  data,
  header,
}: {
  schema: FormSchema;
  data: FormData;
  header?: { title: string; reference: string; client: string; meta?: string };
}) {
  return (
    <article className="panel mx-auto max-w-[860px] px-10 py-10">
      {header && (
        <header className="flex items-start justify-between border-b-2 border-ink pb-5">
          <div>
            <div className="font-mono text-lg font-medium tracking-[0.2em]">IINONE</div>
            <div className="stamp mt-1">Certification body · accredited to ISO/IEC 17021-1</div>
          </div>
          <div className="text-right">
            <div className="eyebrow">{header.title}</div>
            <div className="num text-sm">{header.reference}</div>
            <div className="stamp mt-1">{header.client}</div>
            {header.meta && <div className="stamp">{header.meta}</div>}
          </div>
        </header>
      )}

      {schema.sections.map((section) => {
        const fields = section.fields.filter((f) => visible(f, data));
        if (fields.length === 0) return null;

        return (
          <section key={section.id} className="mt-8 first:mt-6">
            <h2 className="border-b border-outline-variant pb-1 text-base font-medium">{section.title}</h2>
            <div className="mt-3 space-y-4">
              {fields.map((f) => (
                <DocumentField key={f.id} field={f} value={data[f.id]} />
              ))}
            </div>
          </section>
        );
      })}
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
                    <th key={c.id}>{c.label}</th>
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
