"use client";

import { useState } from "react";
import { clearPersonalBrowserData } from "@/lib/auth/prepareSignOut";

const OWNER_KEY = "elostate.browserOwner.v1";

/** A short, non-reversible tag for an account id: enough to tell two people apart, never the id itself. */
export function ownerTag(userId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/**
 * When a different person signs in on this browser, clear what the previous person left (review 2026-12-15). Sign-out
 * clears it already; this covers the session that simply expired, or a sign-out that never ran (a closed laptop).
 * Runs in render, through a state initializer, on purpose: a page's own effects run before its layout's, so an
 * effect here would fire after Decisions had already loaded the previous person's draft. Rendered before the page.
 */
export function checkBrowserOwner(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    const tag = ownerTag(userId);
    const prev = window.localStorage.getItem(OWNER_KEY);
    if (prev !== null && prev !== tag) clearPersonalBrowserData();
    if (prev !== tag) window.localStorage.setItem(OWNER_KEY, tag);
  } catch {
    /* storage disabled — nothing was kept */
  }
}

export function BrowserOwner({ userId }: { userId: string | null }) {
  useState(() => {
    if (userId) checkBrowserOwner(userId);
    return null;
  });
  return null;
}
