"use client";

import { useEffect, useRef, useState } from "react";
import { OutageNotice } from "@/components/system/OutageNotice";

/**
 * The page-wide notices, fixed at the top of the window (review round 55). In the page flow the Sales Coach, C.A.R.E and
 * locked Remote Sales shells (fixed, full window, z-60) covered them, so most signed-in people never saw an outage or the
 * sample-data line. Each line can be hidden. The bar's height is kept in the --top-notices-h CSS variable, and the
 * TopBar, sidebar, page and full-window shells start below it, so it never lies over their own top controls (cross-exam
 * round 56); with no line showing it is 0px. Since nothing is laid under it any more it sits at z-45, above the TopBar
 * (z-30) and sidebar (z-40) and under every dialog (z-50 and up), so a dialog's Close button is never under the bar
 * (review round 56).
 */
export const TOP_NOTICES_VAR = "--top-notices-h";
export const SAMPLE_DATA_LINE = "Sample data — this is a demo company for trials and training. Nothing here is a real customer.";
const SAMPLE_HIDDEN_KEY = "elostate.sampleDataNoticeHidden";

function SampleDataNotice() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SAMPLE_HIDDEN_KEY) === "1") setHidden(true);
    } catch {
      /* storage refused: the line shows */
    }
  }, []);
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      window.sessionStorage.setItem(SAMPLE_HIDDEN_KEY, "1");
    } catch {
      /* storage refused: hidden on this page only */
    }
  };
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-2 border-b border-amber-500/40 bg-surface-raised px-4 py-1.5 text-center text-xs text-primary shadow-sm">
      <span>{SAMPLE_DATA_LINE}</span>
      <button type="button" onClick={hide} className="text-secondary underline underline-offset-2 hover:text-primary">
        Hide
      </button>
    </div>
  );
}

export function TopNotices({ sandbox = false }: { sandbox?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty(TOP_NOTICES_VAR, `${el.offsetHeight}px`);
    set();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty(TOP_NOTICES_VAR);
    };
  }, []);
  return (
    <div ref={ref} className="fixed inset-x-0 top-0 z-[45] flex flex-col">
      {sandbox && <SampleDataNotice />}
      <OutageNotice />
    </div>
  );
}
