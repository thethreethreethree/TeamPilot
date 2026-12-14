"use client";

import { useEffect, useRef } from "react";

/**
 * The keyboard behavior every dialog owes its user (2026-12-15), shared by <Modal> and the hand-built dialogs whose
 * layout differs from it:
 *  - Escape closes it
 *  - Tab stays inside it
 *  - opening it moves focus in (a form field first, else a button other than Close)
 *  - closing it returns focus to whatever opened it
 *  - the page behind does not scroll
 *
 * Six hand-built dialogs (add agent, team passwords, reset password, the Care hand-off, the mobile Care sheet, the
 * pitch dispute) had none of this: Escape did nothing and focus stayed on the page behind, so a keyboard user tabbed
 * through controls they could not see. Attach the returned ref to the element with role="dialog".
 *
 * A dialog that is mounted only while open can leave `open` at its default.
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void, open = true) {
  const dialogRef = useRef<T | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  // Open/close lifecycle — runs ONLY when `open` flips, not on every parent re-render. Listing `onClose` here once made
  // every keystroke in a parent re-focus the close X; the keydown listener below takes the latest `onClose` instead.
  useEffect(() => {
    if (!open) return;

    restoreFocusRef.current = document.activeElement as HTMLElement | null;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Prefer a form field so a form dialog opens with the cursor in it; a confirmation falls back to its first button
    // that isn't Close.
    const frame = requestAnimationFrame(() => {
      const root = dialogRef.current;
      if (!root) return;
      const first =
        root.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), select:not([disabled])") ??
        root.querySelector<HTMLElement>('button:not([disabled]):not([aria-label="Close"])') ??
        root.querySelector<HTMLElement>("button:not([disabled])");
      first?.focus();
    });

    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = originalOverflow;
      restoreFocusRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return dialogRef;
}
