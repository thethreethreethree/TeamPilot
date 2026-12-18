"use client";

import { useId, useState, type ReactNode } from "react";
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
  const panelId = useId();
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
        aria-controls={panelId}
        onClick={toggle}
        className="inline-flex items-center gap-1 rounded text-xs text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} aria-hidden />
        {label}
      </button>
      {open && (
        <div id={panelId} className="mt-2 space-y-3">
          {children}
        </div>
      )}
    </div>
  );
}
