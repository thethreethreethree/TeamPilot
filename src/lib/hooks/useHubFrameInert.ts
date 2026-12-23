"use client";

import { useEffect } from "react";

/**
 * While a full-screen module shell covers the hub (a locked account's Sales Coach, C.A.R.E or Remote Sales shell, or
 * the no-access page), the hub sidebar behind it is out of sight but was still in the tab order and the screen reader's
 * page: Tab walked through links no one could see (cross-examination 2026-12-24, S2). This marks every element tagged
 * `data-hub-frame` as inert for as long as the covering shell is mounted, and puts it back after.
 */
export function useHubFrameInert(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    // Which elements this hook made inert, so cleanup leaves alone any that were inert already.
    const ours = new Set<HTMLElement>();
    const apply = () => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-hub-frame]"))) {
        if (ours.has(el) || el.hasAttribute("inert")) continue;
        el.setAttribute("inert", "");
        ours.add(el);
      }
    };
    apply();
    // A tagged element can mount after the shell: the sidebar's "Expand sidebar" button appears only once the
    // collapsed state is read from storage, after this effect ran, and it stayed in the Tab order (cross-examination
    // round 2, 2026-12-24). Watch for late arrivals while the shell covers the hub.
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(apply);
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      for (const el of ours) el.removeAttribute("inert");
    };
  }, [active]);
}
