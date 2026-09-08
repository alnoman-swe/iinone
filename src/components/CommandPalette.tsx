"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  Building2,
  CornerDownLeft,
  Flag,
  Layers,
  ReceiptText,
  Search,
  SquareArrowOutUpRight,
  User,
} from "lucide-react";

import { lookup } from "@/app/search-actions";
import { DESTINATIONS, type Hit, type HitKind } from "@/lib/search";

/**
 * ⌘K.
 *
 * One list, not a menu with a search box in it: pages, actions and records are
 * ranked together by `search.ts`, so "acme" and "receivables" are the same
 * gesture. Built on the native <dialog>, which brings the modal backdrop, the
 * focus trap and Escape-to-close with no library and no focus-management code.
 */

const ICON: Record<HitKind, typeof Search> = {
  CYCLE: Layers,
  CLIENT: Building2,
  INVOICE: ReceiptText,
  FINDING: Flag,
  CERTIFICATE: Award,
  PERSON: User,
  PAGE: SquareArrowOutUpRight,
  ACTION: CornerDownLeft,
};

const LABEL: Record<HitKind, string> = {
  CYCLE: "Cycle",
  CLIENT: "Client",
  INVOICE: "Invoice",
  FINDING: "Finding",
  CERTIFICATE: "Certificate",
  PERSON: "Person",
  PAGE: "Go to",
  ACTION: "Action",
};

/** `g` then a letter, for the destinations worth a two-key jump. */
const JUMPS: Record<string, string> = {
  w: "/work",
  r: "/reviews",
  c: "/clients",
  a: "/audits",
  f: "/findings",
  i: "/invoices",
  p: "/pipeline",
  d: "/appointments",
};

/** Suggested before anything is typed: the fixed destinations, in nav order. */
const RESTING = DESTINATIONS.filter((d) => d.kind === "PAGE").slice(0, 8);

export function CommandPalette() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The last answer and the query it answers. Everything else is derived from
  // the pair, so no effect ever has to reset state by hand.
  const [result, setResult] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const [cursor, setCursor] = useState(0);

  const q = query.trim();
  const hits = q.length < 2 ? RESTING : result.hits;
  const busy = q.length >= 2 && result.q !== q;

  const close = useCallback(() => {
    dialog.current?.close();
    setOpen(false);
    setQuery("");
    setResult({ q: "", hits: [] });
    setCursor(0);
  }, []);

  const go = useCallback(
    (hit: Hit) => {
      close();
      router.push(hit.href);
    },
    [close, router],
  );

  /* ---- opening: ⌘K, Ctrl+K, and `g <letter>` ---- */
  useEffect(() => {
    let awaitingJump = false;

    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dialog.current?.showModal();
        setOpen(true);
        // The dialog is only in the layout tree once open, so focus has to wait
        // for it rather than being set in the same tick.
        requestAnimationFrame(() => input.current?.focus());
        return;
      }

      // Never steal a keystroke from something the user is typing into.
      const el = e.target as HTMLElement | null;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        el?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "")
      )
        return;

      if (awaitingJump) {
        awaitingJump = false;
        const href = JUMPS[e.key.toLowerCase()];
        if (href) {
          e.preventDefault();
          router.push(href);
        }
        return;
      }
      if (e.key === "g") awaitingJump = true;
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  /* ---- searching, debounced ---- */
  useEffect(() => {
    if (!open || q.length < 2) return;

    let live = true;
    const t = setTimeout(async () => {
      const found = await lookup(q);
      // A slow response for a query the user has moved on from must not land.
      if (!live) return;
      setResult({ q, hits: found });
      setCursor(0);
    }, 140);

    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => (hits.length ? (c + 1) % hits.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => (hits.length ? (c - 1 + hits.length) % hits.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = hits[cursor];
      if (hit) go(hit);
    }
  };

  return (
    <dialog
      ref={dialog}
      onClose={close}
      onClick={(e) => {
        // The backdrop is the dialog element itself; the panel inside stops
        // the event, so this only ever fires on a click outside.
        if (e.target === dialog.current) close();
      }}
      className="palette"
      aria-label="Search and commands"
    >
      <div className="palette-panel" onClick={(e) => e.stopPropagation()}>
        <div className="palette-field">
          <Search size={17} strokeWidth={2} className="shrink-0 text-muted" aria-hidden />
          <input
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search clients, cycles, invoices, findings…"
            aria-label="Search"
            role="combobox"
            aria-expanded={hits.length > 0}
            aria-controls="palette-results"
            aria-activedescendant={hits[cursor] ? `palette-hit-${cursor}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="palette-kbd">Esc</kbd>
        </div>

        {hits.length === 0 ? (
          <p role="status" className="px-5 py-8 text-center text-sm text-muted">
            {busy ? "Searching…" : `Nothing matches “${q}”.`}
          </p>
        ) : (
          /* A combobox listbox: focus stays in the field, the cursor row is the
             active descendant, and each row is an option rather than a button. */
          <ul id="palette-results" role="listbox" aria-label="Results" className="palette-list">
            {hits.map((hit, i) => {
              const Icon = ICON[hit.kind];
              return (
                <li
                  key={hit.id}
                  id={`palette-hit-${i}`}
                  role="option"
                  aria-selected={i === cursor}
                  onClick={() => go(hit)}
                  onMouseEnter={() => setCursor(i)}
                  className="palette-row"
                >
                  <Icon size={16} strokeWidth={2} className="shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate font-medium">{hit.title}</span>
                    {hit.detail && (
                      <span className="block truncate text-xs text-muted">{hit.detail}</span>
                    )}
                  </span>
                  <span className="palette-kind">{LABEL[hit.kind]}</span>
                </li>
              );
            })}
          </ul>
        )}

        <footer className="palette-foot">
          <span>
            <kbd className="palette-kbd">↑</kbd>
            <kbd className="palette-kbd">↓</kbd> to move
          </span>
          <span>
            <kbd className="palette-kbd">↵</kbd> to open
          </span>
          <span className="ml-auto">
            <kbd className="palette-kbd">g</kbd> then a letter jumps
          </span>
        </footer>
      </div>
    </dialog>
  );
}

/** The spine's affordance for the palette — a search box that is really a button. */
const noop = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform ?? "");

export function CommandTrigger({ className = "" }: { className?: string }) {
  // Server and client disagree about the platform; this is the sanctioned way
  // to hold that without a setState-in-effect or a hydration mismatch.
  const mac = useSyncExternalStore(noop, isMac, () => true);

  return (
    <button
      type="button"
      onClick={() =>
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }),
        )
      }
      className={`command-trigger ${className}`}
    >
      <Search size={15} strokeWidth={2} aria-hidden />
      <span>Search…</span>
      <kbd className="ml-auto">{mac ? "⌘" : "Ctrl "}K</kbd>
    </button>
  );
}
