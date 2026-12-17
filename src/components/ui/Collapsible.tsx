"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * A section the founder asked to keep but not show: "do not delete the features … just simply hide by the collapsable
 * feature, make it collapsed by default" (Coaching mode edits, 2026-12-18). Closed on every visit; its contents are not
 * mounted until it is opened, so a hidden tool costs no request. Controlled when `open`/`onOpenChange` are given.
 */
export function Collapsible({
  label,
  children,
  open: openProp,
  onOpenChange,
  className = "",
}: {
  label: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const toggle = () => {
    if (onOpenChange) onOpenChange(!open);
    else setOwn(!open);
  };
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="inline-flex items-center gap-1 text-xs text-secondary hover:text-primary"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
        {label}
      </button>
      {open && <div className="mt-2 space-y-3">{children}</div>}
    </div>
  );
}
