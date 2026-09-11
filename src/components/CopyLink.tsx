"use client";

import { useState } from "react";
import { ArrowSquareOut, Check, Copy } from "@/components/icons";

/**
 * A public URL, shown in full and copyable in one click.
 *
 * Shown rather than hidden behind a "copy" button on purpose: somebody about to
 * paste a link into a client email wants to read it first, and a link they
 * cannot see is a link they do not trust.
 */
export function CopyLink({ url, label }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="min-w-0">
      {label && <div className="eyebrow mb-1.5">{label}</div>}
      <div className="flex items-stretch gap-1.5">
        <code className="num min-w-0 flex-1 truncate rounded-md border border-outline-variant bg-charcoal-25 px-3 py-2 text-xs leading-6 text-muted">
          {url}
        </code>
        <button
          type="button"
          className="btn btn-quiet btn-sm shrink-0"
          onClick={async () => {
            // Clipboard access is refused outside a secure context; falling back
            // to a selection beats a button that silently does nothing.
            try {
              await navigator.clipboard.writeText(url);
            } catch {
              window.prompt("Copy this link", url);
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
        <a className="btn btn-quiet btn-sm shrink-0" href={url} target="_blank" rel="noreferrer">
          <ArrowSquareOut size={14} aria-hidden />
          <span className="sr-only">Open in a new tab</span>
        </a>
      </div>
    </div>
  );
}
