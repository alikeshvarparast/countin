"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useDialogFocus({
  open,
  containerRef,
  onEscape,
  initialFocus = "title",
}: {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onEscape: () => void;
  initialFocus?: "title" | "first";
}) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = containerRef.current;
    const focusables = () =>
      [...(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
        (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
      );

    const title = node?.querySelector<HTMLElement>("[data-dialog-title]");
    if (initialFocus === "title" && title) {
      title.tabIndex = -1;
      title.focus();
    } else {
      focusables()[0]?.focus();
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const list = focusables();
      if (list.length === 0) {
        event.preventDefault();
        title?.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === title || !node.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !node.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open, containerRef, initialFocus]);
}

export function Modal({
  title,
  eyebrow,
  titleId,
  onClose,
  children,
}: {
  title: string;
  eyebrow?: string;
  titleId?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const headingId = titleId ?? "modal-title";
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useDialogFocus({ open: mounted, containerRef: panelRef, onEscape: onClose });

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center p-4 pb-[calc(env(safe-area-inset-bottom)+4.75rem)] sm:items-center sm:pb-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
    >
      <button type="button" className="absolute inset-0 bg-ink/40" aria-label="Close" onClick={onClose} />
      <div
        ref={panelRef}
        className="relative z-10 max-h-[min(85dvh,calc(100dvh-env(safe-area-inset-bottom)-5.5rem))] w-full max-w-lg overflow-y-auto rounded-3xl border border-line bg-card p-5 shadow-[0_24px_64px_rgba(63,58,52,0.2)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && <p className="text-xs uppercase tracking-[0.18em] text-secondary">{eyebrow}</p>}
            <h4 id={headingId} data-dialog-title="" className="mt-1 font-display text-lg outline-none">
              {title}
            </h4>
          </div>
          <button
            type="button"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink/60 hover:bg-muted hover:text-ink"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
