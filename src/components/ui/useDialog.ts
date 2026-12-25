"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";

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
 * What was typed is not thrown away by a stray key or click (2026-12-25). Most dialogs keep their fields only while
 * they are open, so an Escape or a click on the backdrop wiped a half-written note with no way back, the same shape as
 * the extension sign-in that wiped the Formulate box. Once the person has typed in the dialog and the text is still
 * there, the first Escape (and the first backdrop click, through `requestClose`) keeps it open and says so; a second
 * one closes it. The Close and Cancel buttons are deliberate and close at once.
 *
 * A dialog that is mounted only while open can leave `open` at its default.
 */
export const KEEP_TYPED_NOTE = "Kept open so you don't lose what you typed. Press Escape or click outside again to close without it.";

const TEXT_INPUT = /^(text|search|email|url|tel|number|password)$/;

function isTextField(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return TEXT_INPUT.test(el.type || "text");
  return el instanceof HTMLElement && el.isContentEditable;
}

function textOf(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
  return el.textContent ?? "";
}

export type DialogRef<T extends HTMLElement> = MutableRefObject<T | null> & {
  /** For a backdrop click: closes, unless the person typed here and has not been warned yet. */
  requestClose: () => void;
  /**
   * Whether this Escape is this dialog's to act on: not one a field inside already handled (an @-menu, a date picker),
   * not one pressed while an input method is still composing, and only for the topmost open dialog, so Escape in a
   * dialog opened from another closes the inner one alone (cross-exam and supervisor round 29).
   */
  escapeIsMine: (e: KeyboardEvent) => boolean;
};

// The open dialogs, oldest first. Every dialog joins through useKeepTyped while it is open; a popover that closes on
// Escape (the command palette, a Learning Mode hint, a menu) joins through useDialogLayer.
const openLayers: object[] = [];

// Safari sends the Escape that ends an input method's composition with isComposing false and keyCode 229 (cross-exam
// round 30).
export function composing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

/**
 * For a popover that closes on Escape but is not a dialog (the command palette, a hint, a menu). While open it is the
 * top layer, so the dialog beneath leaves that Escape alone: before, the dialog's earlier document listener took it,
 * spending its one warning or closing (cross-exam round 30). Returns whether an Escape is this popover's to act on.
 */
export function useDialogLayer(open: boolean): (e: KeyboardEvent) => boolean {
  const layerRef = useRef<object>({});
  useEffect(() => {
    if (!open) return;
    const layer = layerRef.current;
    openLayers.push(layer);
    return () => {
      const at = openLayers.lastIndexOf(layer);
      if (at >= 0) openLayers.splice(at, 1);
    };
  }, [open]);
  return useCallback(
    // A held-down Escape repeats; only the first press counts, so holding it never closes what the first press kept.
    (e: KeyboardEvent) => e.key === "Escape" && !e.repeat && !composing(e) && openLayers[openLayers.length - 1] === layerRef.current,
    [],
  );
}

/**
 * The keep-what-was-typed rule on its own, for a panel that handles its own focus and scroll (the feedback panel, Ask
 * Jeff). Attach the returned ref to the element that holds the fields; call `requestClose` from Escape and from the
 * backdrop. useDialog uses it too, so every dialog follows one rule.
 */
/**
 * Something on screen that cannot be got back once the dialog closes, such as a password shown once. While `holds()`
 * is true, the first stray close is held with `note`, the same way typed text is.
 */
export type KeepShown = { holds: () => boolean; note: string };

export function useKeepTyped<T extends HTMLElement = HTMLDivElement>(onClose: () => void, open = true, keep?: KeepShown): DialogRef<T> {
  const onCloseRef = useRef(onClose);
  const keepRef = useRef(keep);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    keepRef.current = keep;
  }, [onClose, keep]);

  // One object for the dialog's life: the ref React attaches, the fields typed in, and the note. Its functions read
  // them only when called, never while rendering.
  const [guard] = useState(() => {
    const typed = new Set<HTMLElement>();
    let note: HTMLElement | null = null;
    const ref = { current: null } as DialogRef<T>;
    const dropNote = () => {
      note?.remove();
      note = null;
    };
    const holdsTyping = () => {
      const root = ref.current;
      for (const el of typed) {
        if (el.isConnected && (!root || root.contains(el)) && textOf(el).trim() !== "") return true;
      }
      return false;
    };
    // The note sits outside the dialog's own tree (React owns that), above every layer, and is read out.
    const showNote = () => {
      const el = document.createElement("div");
      el.setAttribute("role", "alert");
      el.className =
        "fixed left-1/2 top-4 -translate-x-1/2 z-[1000] max-w-md rounded-lg border-2 border-amber-500 bg-surface-raised px-4 py-2 text-sm text-primary shadow-lg";
      el.textContent = holdsTyping() ? KEEP_TYPED_NOTE : (keepRef.current?.note ?? KEEP_TYPED_NOTE);
      document.body.appendChild(el);
      note = el;
    };
    const layer = {};
    ref.escapeIsMine = (e: KeyboardEvent) =>
      e.key === "Escape" && !e.repeat && !e.defaultPrevented && !composing(e) && openLayers[openLayers.length - 1] === layer;
    ref.requestClose = () => {
      if (!note && (holdsTyping() || keepRef.current?.holds() === true)) {
        showNote();
        return;
      }
      dropNote();
      onCloseRef.current();
    };
    return {
      ref,
      typed,
      layer,
      dropNote,
      // Only what the person typed counts: a field the dialog filled in itself is not theirs to lose. Typing again
      // after the note takes the note away, so the next stray close is held again.
      onInput: (e: Event) => {
        const root = ref.current;
        if (!root || !(e.target instanceof HTMLElement) || !root.contains(e.target) || !isTextField(e.target)) return;
        typed.add(e.target);
        dropNote();
      },
    };
  });

  useEffect(() => {
    if (!open) return;
    const typed = guard.typed;
    typed.clear();
    const onInput = guard.onInput;
    document.addEventListener("input", onInput, true);
    openLayers.push(guard.layer);
    return () => {
      const at = openLayers.lastIndexOf(guard.layer);
      if (at >= 0) openLayers.splice(at, 1);
      document.removeEventListener("input", onInput, true);
      guard.dropNote();
      typed.clear();
    };
  }, [open, guard]);

  return guard.ref;
}

export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void, open = true, keep?: KeepShown): DialogRef<T> {
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useKeepTyped<T>(onClose, open, keep);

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
  }, [open, dialogRef]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!dialogRef.escapeIsMine(e)) return;
        e.preventDefault();
        dialogRef.requestClose();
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
  }, [open, dialogRef]);

  return dialogRef;
}
