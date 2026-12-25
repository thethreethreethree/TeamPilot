"use client";

import { useEffect, useState } from "react";
import { DEFAULT_RISK_LIMITS, riskWords, type RiskLimits, type RiskReason } from "@/lib/coach/remote/dealRisk";
import { createClient } from "@/lib/supabase/client";

/**
 * The company's deal-warning limits (R4, 0407) for every pipeline screen: fetched once per page and shared, so the
 * board, the panel, the forecast and drivers judge warnings at the same limits the nightly record and Ask use. Until
 * loaded, and if the read fails, the defaults — with `failed` set so a screen can say so.
 */
type State = { limits: RiskLimits; words: Record<RiskReason, string>; failed: boolean; loaded: boolean };
let shared: Promise<RiskLimits | null> | null = null;
/** Fired when the limits were saved: every mounted screen reads them again in place, instead of the page reloading
 *  and throwing away what was typed elsewhere on it (founder 2026-12-24: a sign-in or save must never wipe a box). */
export const RISK_LIMITS_CHANGED = "deal-risk-limits-changed";
// The cache belongs to whoever is signed in (review 2026-11-30): a sign-out or sign-in in the same tab — a shared
// device — must not carry one company's limits into another's screens. Watched once per tab.
let watching = false;
function watchSignIn() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  try {
    createClient().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") shared = null;
    });
  } catch {
    watching = false;
  }
}
const load = () =>
  (shared ??= fetch("/api/coach/remote/deal-warning-limits", { cache: "no-store" })
    .then(async (r) => (r.ok ? (((await r.json()) as { limits?: RiskLimits }).limits ?? null) : null))
    .catch(() => null));

export function useRiskLimits(): State {
  const [state, setState] = useState<State>({ limits: DEFAULT_RISK_LIMITS, words: riskWords(DEFAULT_RISK_LIMITS), failed: false, loaded: false });
  useEffect(() => {
    let live = true;
    let seq = 0; // only the newest read lands: an older, slower answer never puts back limits replaced by a save
    watchSignIn();
    const read = () => {
      const mine = ++seq;
      void load().then((l) => {
        if (!live || mine !== seq) return;
        if (!l) {
          shared = null; // a failure isn't cached: the next screen asks again
          setState((s) => ({ ...s, failed: true, loaded: true }));
        } else setState({ limits: l, words: riskWords(l), failed: false, loaded: true });
      });
    };
    read();
    window.addEventListener(RISK_LIMITS_CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(RISK_LIMITS_CHANGED, read);
    };
  }, []);
  return state;
}

/** For the settings screen: after saving new limits, every screen showing them reads them fresh, in place. */
export function forgetRiskLimits() {
  shared = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(RISK_LIMITS_CHANGED));
}
