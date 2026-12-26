"use client";

import { useEffect, useState } from "react";
import { OutageNotice } from "@/components/system/OutageNotice";

/**
 * The page-wide notices, fixed at the top of the window (review round 55). In the page flow the Sales Coach, C.A.R.E and
 * locked Remote Sales shells (fixed, full window, z-60) covered them, so most signed-in people never saw an outage or the
 * sample-data line. z-90 sits above those shells and the update banner (z-80), and under the signed-out notice (z-100),
 * which matters more. Each line can be hidden, so a fixed bar never keeps a shell's own header covered.
 */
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
  return (
    <div className="fixed inset-x-0 top-0 z-[90] flex flex-col">
      {sandbox && <SampleDataNotice />}
      <OutageNotice />
    </div>
  );
}
