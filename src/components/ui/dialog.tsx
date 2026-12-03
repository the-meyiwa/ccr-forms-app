"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

// Generous safety fallback above the 160ms CSS close transition; primary unmount happens cleanly via onTransitionEnd
const DIALOG_EXIT_FALLBACK_MS = 260;

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  // Double-rAF guarantees 120Hz displays commit the initial "closed" frame before starting GPU enter transition,
  // and onTransitionEnd + fallback guarantees the exit transition always finishes cleanly before unmount.
  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    } else {
      setVisible(false);
      const timer = setTimeout(() => setMounted(false), DIALOG_EXIT_FALLBACK_MS);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Lock background scroll cleanly
  useEffect(() => {
    if (!mounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mounted]);

  // Escape-to-close + focus inside dialog cleanly after mount frame
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    const prevFocused = document.activeElement as HTMLElement | null;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const focusable = panelRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable) focusable.focus({ preventScroll: true });
        else panelRef.current?.focus({ preventScroll: true });
      });
    });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      prevFocused?.focus?.();
    };
  }, [open, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const state = visible ? "open" : "closed";

  return createPortal(
    <div
      data-state={state}
      className="ccr-dialog-backdrop fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-2 sm:p-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.46)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !open) {
          setMounted(false);
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-surface="dialog"
        data-state={state}
        className={cn(
          "ccr-dialog-panel flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] shadow-lg outline-none",
          maxWidth
        )}
      >
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--border-primary)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-[15px] font-semibold text-[var(--text-primary)] leading-snug"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer shrink-0"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-primary)] px-4 py-3 sm:px-5 pb-safe sm:pb-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
