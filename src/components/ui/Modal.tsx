"use client";

import { X } from "lucide-react";
import { useDialog } from "./useDialog";

/**
 * Shared modal component (audit Tier 3 #24, #25).
 *
 * Handles:
 *  - ESC key to close
 *  - Click-outside to close (optional)
 *  - Focus trap inside the dialog
 *  - Returns focus to the previously focused element on close
 *  - Locks body scroll while open
 *
 * Replaces the ad-hoc modal markup that was duplicated across Tasks, Problems,
 * Resolutions, Team, and Brain pages.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  size = "md",
  closeOnBackdrop = true,
  layerClass = "z-50",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  closeOnBackdrop?: boolean;
  /** The stacking layer. A question the person must answer before anything else (usePromptDialog) sits above every
   *  panel, sheet and banner; ordinary modals keep z-50 so their existing order with other surfaces is unchanged. */
  layerClass?: string;
}) {
  // Escape, focus trap, focus return and scroll lock live in useDialog, shared with the hand-built dialogs.
  const dialogRef = useDialog(onClose, open);

  if (!open) return null;

  const widthClass = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-2xl",
  }[size];

  return (
    // Ends above the update notice (z-[80], supervisor round 60) so a tall dialog's buttons are never under it.
    <div
      className={`fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] bg-black/60 backdrop-blur-sm flex items-center justify-center ${layerClass} p-4`}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) dialogRef.requestClose();
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={`glass-card w-full ${widthClass} p-6 max-h-[calc(90dvh-var(--update-banner-h,0px))] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2
            id="modal-title"
            className="text-sm font-semibold text-primary"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            // p-2 yields a 32px tap zone around the 16px icon — 32+
            // is the practical minimum on touch (WCAG 2.5.5 says 44+
            // but our modals are dense; 32 is the right tradeoff
            // for the in-modal close affordance specifically).
            className="text-muted hover:text-primary p-2 -m-2 rounded-md"
          >
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
