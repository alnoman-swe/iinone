"use client";

import { Moon, Sun } from "lucide-react";
import { useLayoutEffect, useSyncExternalStore } from "react";

const KEY = "iinone-theme";

/*
  `<html data-theme>` is the single source of truth — the CSS reads it, the
  pre-paint script in the root layout writes it, and this button flips it.
  Subscribing to the attribute rather than holding React state means no
  hydration mismatch and no setState in an effect: the server snapshot is
  always light, and the first client render corrects it if the script set dark.
*/
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

/** Light ⇄ dark. Lives on the spine, which is dark in both themes. */
export function ThemeToggle() {
  // Strict Mode's dev remount resets <html> to the attributes React manages
  // from JSX, wiping the one the pre-paint script set. No-op in production.
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(KEY) === "dark") document.documentElement.dataset.theme = "dark";
    } catch {}
  }, []);

  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme === "dark",
    () => false,
  );

  return (
    <button
      type="button"
      className="bell"
      aria-pressed={dark}
      onClick={() => {
        const next = dark ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        // Private browsing can refuse the write; the toggle still works for
        // this page load.
        try {
          localStorage.setItem(KEY, next);
        } catch {}
      }}
    >
      {dark ? <Sun size={16} strokeWidth={2} aria-hidden /> : <Moon size={16} strokeWidth={2} aria-hidden />}
      <span className="sr-only">Dark mode</span>
    </button>
  );
}
