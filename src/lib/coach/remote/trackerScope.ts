import { z } from "zod";

/**
 * A tracker's scope fields as a request carries them (0335, 0361, 0420; RSS Phase 16c, Gong F11.3), shared by creating
 * a tracker and previewing one, so the preview counts exactly what the saved tracker will. One window at most: the
 * first N minutes, the last N minutes, or the first/last P% of the call; and optionally the deal stages it counts at.
 */
export const TrackerScopeFields = {
  withinFirstMinutes: z.number().min(0.5).max(60).nullable().optional(),
  withinLastMinutes: z.number().min(0.5).max(60).nullable().optional(),
  windowPercent: z.number().int().min(5).max(95).nullable().optional(),
  windowFrom: z.enum(["first", "last"]).nullable().optional(),
  stages: z.array(z.string().trim().min(1).max(60)).min(1).max(20).nullable().optional(),
};

type Scope = { withinFirstMinutes?: number | null; withinLastMinutes?: number | null; windowPercent?: number | null; windowFrom?: "first" | "last" | null; stages?: string[] | null };

/** An error sentence when the scope is contradictory; null when it's fine. */
export function scopeError(b: Scope): string | null {
  const windows = [b.withinFirstMinutes, b.withinLastMinutes, b.windowPercent].filter((v) => v != null).length;
  if (windows > 1) return "Pick one window: the first minutes, the last minutes, or a share of the call.";
  if ((b.windowPercent != null) !== (b.windowFrom != null)) return "A share of the call needs both a percent and first or last.";
  return null;
}

/** The stored columns (0335/0420). Stages: trimmed, each once (by stage key), or null for every call. */
export function scopeColumns(b: Scope) {
  const seen = new Set<string>();
  const stages = (b.stages ?? []).map((s) => s.trim().replace(/\s+/g, " ")).filter((s) => s && !seen.has(s.toLowerCase()) && (seen.add(s.toLowerCase()), true));
  return {
    within_first_seconds: b.withinFirstMinutes != null ? Math.round(b.withinFirstMinutes * 60) : null,
    within_last_seconds: b.withinLastMinutes != null ? Math.round(b.withinLastMinutes * 60) : null,
    window_percent: b.windowPercent ?? null,
    window_from: b.windowPercent != null ? (b.windowFrom ?? null) : null,
    stages: stages.length ? stages : null,
  };
}
