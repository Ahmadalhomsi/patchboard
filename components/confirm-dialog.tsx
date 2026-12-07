"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Accessible confirmation dialog built on the native <dialog> element:
 * focus is trapped, Escape cancels, and "Cancel" has focus by default so a
 * stray Enter never confirms a risky action.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmTone = "primary",
  busy = false,
  hideConfirm = false,
  cancelLabel = "Cancel",
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  confirmTone?: "primary" | "danger";
  busy?: boolean;
  hideConfirm?: boolean;
  cancelLabel?: string;
  onConfirm?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-border bg-surface p-0 text-fg shadow-overlay"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <h2 id={titleId} className="border-b border-border px-6 py-4 text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex flex-wrap justify-end gap-3 border-t border-border bg-surface-muted px-6 py-4">
          <button type="button" className="pb-btn pb-btn-secondary" onClick={onClose} disabled={busy} autoFocus>
            {cancelLabel}
          </button>
          {!hideConfirm && onConfirm ? (
            <button
              type="button"
              className={`pb-btn ${confirmTone === "danger" ? "pb-btn-danger" : "pb-btn-primary"}`}
              onClick={onConfirm}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? "Working…" : confirmLabel}
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

export function Callout({
  tone,
  icon,
  children,
}: {
  tone: "warn" | "info" | "risk" | "ok";
  icon?: ReactNode;
  children: ReactNode;
}) {
  const cls = {
    warn: "border-warn/40 bg-warn-soft text-warn-strong",
    info: "border-accent/30 bg-accent-soft text-accent-soft-fg",
    risk: "border-risk/40 bg-risk-soft text-risk-strong",
    ok: "border-ok/40 bg-ok-soft text-ok-strong",
  }[tone];
  return (
    <div className={`flex gap-3 rounded-md border p-3.5 text-sm leading-relaxed ${cls}`}>
      {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : null}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
