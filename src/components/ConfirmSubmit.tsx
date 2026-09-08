"use client";

import type { ReactNode } from "react";

/**
 * A submit button for a server-action form that asks before it fires. Server
 * components cannot attach onSubmit, so the confirmation lives on the button:
 * a declined confirm cancels the click and the form never posts.
 */
export function ConfirmSubmit({
  message,
  className = "btn btn-danger",
  children,
}: {
  message: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
