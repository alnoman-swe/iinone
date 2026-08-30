import type { ReactNode } from "react";
import { parseBlocks, type Span } from "@/lib/markdown";

const spans = (list: Span[]): ReactNode[] =>
  list.map((s, i) => {
    if (s.kind === "bold") return <strong key={i}>{s.text}</strong>;
    if (s.kind === "italic") return <em key={i}>{s.text}</em>;
    if (s.kind === "code")
      return (
        <code key={i} className="font-mono text-[0.9em]">
          {s.text}
        </code>
      );
    return <span key={i}>{s.text}</span>;
  });

const HEADING_SIZE = { 1: "text-lg", 2: "text-base", 3: "text-sm" } as const;

export function Prose({ text, className = "" }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return <p className="text-faint">—</p>;

  return (
    <div className={`text-[14px] ${className}`}>
      {blocks.map((b, i) => {
        if (b.kind === "heading") {
          return (
            <p key={i} className={`mt-4 mb-1 font-semibold ${HEADING_SIZE[b.level]}`}>
              {spans(b.spans)}
            </p>
          );
        }
        if (b.kind === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          return (
            <Tag key={i} className={`my-2 space-y-1 pl-5 ${b.ordered ? "list-decimal" : "list-disc"}`}>
              {b.items.map((item, j) => (
                <li key={j}>{spans(item)}</li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={i} className="my-2 leading-relaxed">
            {spans(b.spans)}
          </p>
        );
      })}
    </div>
  );
}
