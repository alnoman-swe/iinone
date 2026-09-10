"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CALLOUT } from "@/components/ui";

type ConfirmTone = "warn" | "danger";

type PendingConfirm = {
  id: string;
  message: string;
  tone: ConfirmTone;
  confirmLabel: string;
  cancelLabel: string;
  resolve: (v: boolean) => void;
};

type ToastApi = {
  /** Replaces `window.confirm`: resolves true/false from a toast, not a blocking dialog. */
  confirm: (
    message: string,
    opts?: { tone?: ConfirmTone; confirmLabel?: string; cancelLabel?: string },
  ) => Promise<boolean>;
};

const ToastContext = createContext<ToastApi | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm[]>([]);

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
    <ToastContext.Provider value={{ confirm }}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end"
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
        <Icon size={18} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden />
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
