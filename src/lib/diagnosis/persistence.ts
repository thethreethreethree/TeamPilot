"use client";

import type { DiagnosisRun } from "./types";

/**
 * Local persistence for in-progress diagnosis runs (audit Tier 2 #13).
 *
 * Uses localStorage. Scoped by a stable key per browser. Survives refresh and
 * navigation. Not synced across browsers/devices (that requires Supabase, which
 * is intentionally deferred).
 *
 * When the Supabase-backed diagnosis_runs table lands, this layer becomes
 * the offline fallback — same shape, same API.
 */

const KEY = "execos.diagnosis.run.v1";

type PersistedRun = {
  run: DiagnosisRun;
  savedAt: string;
};

export function loadRun(): PersistedRun | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    // The page reads run.candidates.length and the other lists on mount: a saved run of another shape (an older
    // build, a hand edit, `null`) crashed the page on every load. Anything that isn't a run starts fresh instead.
    const p = JSON.parse(raw) as { run?: unknown; savedAt?: unknown } | null;
    const run = (p && typeof p === "object" ? p.run : null) as Record<string, unknown> | null;
    if (
      !run ||
      typeof run !== "object" ||
      typeof run.startedAt !== "string" ||
      !Array.isArray(run.retrospective) ||
      !Array.isArray(run.outsideViews) ||
      !Array.isArray(run.candidates)
    ) {
      return null;
    }
    return { run: run as unknown as DiagnosisRun, savedAt: typeof p!.savedAt === "string" ? p!.savedAt : "" };
  } catch {
    return null;
  }
}

export function saveRun(run: DiagnosisRun): void {
  if (typeof window === "undefined") return;
  try {
    const persisted: PersistedRun = { run, savedAt: new Date().toISOString() };
    window.localStorage.setItem(KEY, JSON.stringify(persisted));
  } catch {
    // localStorage may be full or disabled — silent fail is correct here, the
    // user just loses persistence for this session.
  }
}

export function clearRun(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
