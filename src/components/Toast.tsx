"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CALLOUT } from "@/components/ui";
import { X } from "@/components/icons";

type ConfirmTone = "warn" | "danger";

type PendingConfirm = {
  id: string;
  message: string;
  tone: ConfirmTone;
  confirmLabel: string;
  cancelLabel: string;
  resolve: (v: boolean) => void;
};

type NoteTone = "success" | "info" | "danger";
type Note = { id: string; message: string; tone: NoteTone };

type ToastApi = {
  /** Replaces `window.confirm`: resolves true/false from a toast, not a blocking dialog. */
  confirm: (
    message: string,
    opts?: { tone?: ConfirmTone; confirmLabel?: string; cancelLabel?: string },
  ) => Promise<boolean>;
  /** A passing notice: confirms something happened, then gets out of the way. */
  notify: (message: string, tone?: NoteTone) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);

  const notify = useCallback<ToastApi["notify"]>((message, tone = "success") => {
    // ponytail: newest three only; a queue if actions ever fire in bursts.
    setNotes((n) => [...n.slice(-2), { id: crypto.randomUUID(), message, tone }]);
  }, []);
  const dismiss = (id: string) => setNotes((n) => n.filter((t) => t.id !== id));

  const confirm = useCallback<ToastApi["confirm"]>((message, opts) => {
    return new Promise((resolve) => {
      setPending((p) => [
        ...p,
        {
          id: crypto.randomUUID(),
          message,
          tone: opts?.tone ?? "warn",
          confirmLabel: opts?.confirmLabel ?? "Confirm",
          cancelLabel: opts?.cancelLabel ?? "Cancel",
          resolve,
        },
      ]);
    });
  }, []);

  const settle = (id: string, value: boolean) =>
    setPending((p) => {
      p.find((t) => t.id === id)?.resolve(value);
      return p.filter((t) => t.id !== id);
    });

  return (
    <ToastContext.Provider value={{ confirm, notify }}>
      {children}
      <div
        className="pointer-events-none fixed right-4 top-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
        role="status"
        aria-live="polite"
      >
        {notes.map((n) => (
          <NoteToast key={n.id} {...n} onDone={() => dismiss(n.id)} />
        ))}
      </div>
      <div
        className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 p-4"
        aria-live="assertive"
      >
        {pending.map((t) => (
          <ConfirmToast key={t.id} {...t} onSettle={(v) => settle(t.id, v)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ConfirmToast({
  message,
  tone,
  confirmLabel,
  cancelLabel,
  onSettle,
}: Omit<PendingConfirm, "id" | "resolve"> & { onSettle: (v: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  const { wrap, Icon } = CALLOUT[tone];

  return (
    <div
      role="alertdialog"
      aria-modal="false"
      className={`toast-in pointer-events-auto w-full max-w-sm rounded-xl border shadow-xl ${wrap}`}
      onKeyDown={(e) => e.key === "Escape" && onSettle(false)}
    >
      <div className="flex gap-3 px-4 py-3.5">
        <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-sm leading-relaxed">{message}</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-outline-variant/60 px-4 py-2.5">
        <button ref={cancelRef} type="button" className="btn btn-quiet btn-sm" onClick={() => onSettle(false)}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tone === "danger" ? "btn-danger" : ""}`}
          onClick={() => onSettle(true)}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

function NoteToast({ message, tone, onDone }: Omit<Note, "id"> & { onDone: () => void }) {
  const { wrap, Icon } = CALLOUT[tone];
  return (
    <div className={`toast-in toast-note pointer-events-auto overflow-hidden rounded-xl border shadow-lg ${wrap}`}>
      <div className="flex items-start gap-3 px-4 py-3">
        <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-sm font-medium leading-relaxed">{message}</p>
        <button type="button" onClick={onDone} className="-mr-1 rounded-md p-1 opacity-60 hover:opacity-100" aria-label="Dismiss">
          <X size={14} aria-hidden />
        </button>
      </div>
      <div
        className="toast-fuse h-0.5 bg-current opacity-30"
        style={{ "--life": "4.5s" } as React.CSSProperties}
        onAnimationEnd={onDone}
      />
    </div>
  );
}
