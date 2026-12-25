/**
 * A paid AI run whose answer was lost (sweep 2026-12-25, review round 41).
 *
 * When the connection drops, or a gateway answers 502/503 with no sentence, the server function is usually still
 * running the AI: it stops only at its route's maxDuration. A read of the saved copy straight away then finds nothing,
 * and saying "nothing was saved" would free the paid button while the first run is still on its way, so one more
 * press pays twice and the first result lands later anyway. So a read that works and shows nothing new is only taken
 * as "nothing was saved" once the route's maxDuration (plus a margin) has passed since the press, or when the loss
 * itself says the function has stopped: a 504 or 408 (the platform stopped it) or a 2xx whose body was cut off (it
 * answered). Before then it is "running": the panel says the run may still be going and holds the paid button behind
 * a read-only Check again.
 */

/** How long past the route's maxDuration a lost run is still allowed to land, for the save after the answer. */
export const LOST_MARGIN_MS = 15_000;

/** What a read of the saved copy showed: a new copy, nothing new, or the read itself failed. */
export type LostRead = "new" | "none" | "failed";
/** The read, judged against the clock: "running" is a "none" that came too soon to mean nothing was saved. */
export type LostVerdict = LostRead | "running";

export interface LostRun {
  /** When the paid button was pressed (ms since epoch). */
  pressedAt: number;
  /** The route's maxDuration, in ms. */
  budgetMs: number;
  /** The loss itself says the function is no longer running (504/408, or a 2xx cut off). */
  stopped: boolean;
}

/** At the press: the time, and the maxDuration (in seconds) the route exports. */
export function startLostRun(maxDurationS: number, now: number = Date.now()): LostRun {
  return { pressedAt: now, budgetMs: maxDurationS * 1000, stopped: false };
}

/**
 * Whether a lost answer says the function has stopped. `status` is the HTTP status the loss came with: 0 or null when
 * no answer came at all (still running, as far as anyone knows).
 */
export function lossStopped(status: number | null | undefined): boolean {
  if (!status) return false;
  return status === 504 || status === 408 || (status >= 200 && status < 300);
}

/** The run, marked with how its answer was lost. */
export function markLost(run: LostRun, status: number | null | undefined): LostRun {
  return { ...run, stopped: run.stopped || lossStopped(status) };
}

/** Judge a read of the saved copy: a "none" before the route could have finished is "running". */
export function lostVerdict(read: LostRead, run: LostRun | null, now: number = Date.now()): LostVerdict {
  if (read !== "none" || !run || run.stopped) return read;
  return now - run.pressedAt < run.budgetMs + LOST_MARGIN_MS ? "running" : "none";
}

/**
 * A key for comparing a copy shown from a POST answer with the copy a GET reads back. Postgres jsonb does not keep key
 * order, so JSON.stringify of the two never matched and an old copy read back looked new (review round 41). Object keys
 * are sorted at every depth and undefined members are dropped, as JSON does; array order is kept.
 */
export function stableKey(value: unknown): string {
  return JSON.stringify(canonical(value)) ?? "null";
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : canonical(v)));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = canonical(v);
    }
    return out;
  }
  return value;
}
