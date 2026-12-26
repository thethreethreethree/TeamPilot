/**
 * Held paid runs kept across a reload (review round 49). A screen's hold on a paid button lived in memory only, so a
 * reload within the hold forgot a stopped run: the next press went out, the server's claim refused it (409, nothing
 * paid), and the screen then said the run was "already being written", which was untrue, and the new hold ran from the
 * second press. The extensions keep their holds in chrome.storage; the web keeps them here, in sessionStorage: this tab
 * only, gone when it closes, and every read drops a hold whose time has passed. Each screen names its own `scope`, so two
 * screens' keys never meet. Storage that is unavailable (private mode, full) just keeps the hold in memory, as before.
 */
import { LOST_MARGIN_MS, lostRunEndsAt, type LostRun } from "@/lib/http/lostAnswer";

// pressedAt (review round 49): when the paid button was pressed, kept by screens that read a saved copy back and judge
// it against the press; restored holds from usePaidRunHold leave it out.
export type StoredHold = { endsAt: number; busy?: boolean; stopped?: boolean; pressedAt?: number };
const PREFIX = "elostate-held-run:";
const storeKey = (scope: string) => `${PREFIX}${scope}`;

function readAll(scope: string): Record<string, StoredHold> {
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(storeKey(scope));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, StoredHold> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const h = v as { endsAt?: unknown; busy?: unknown; stopped?: unknown; pressedAt?: unknown };
      if (h && typeof h.endsAt === "number" && Number.isFinite(h.endsAt)) {
        const pressedAt = typeof h.pressedAt === "number" && Number.isFinite(h.pressedAt) && h.pressedAt <= h.endsAt ? { pressedAt: h.pressedAt } : {};
        out[k] = { endsAt: h.endsAt, ...(h.busy === true ? { busy: true } : {}), ...(h.stopped === true ? { stopped: true } : {}), ...pressedAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(scope: string, holds: Record<string, StoredHold>): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (Object.keys(holds).length === 0) sessionStorage.removeItem(storeKey(scope));
    else sessionStorage.setItem(storeKey(scope), JSON.stringify(holds));
  } catch {
    // Unavailable or full: the hold stays in memory only.
  }
}

/** The scope's holds still running at `now`; ones whose time has passed are dropped from storage too. */
export function readHolds(scope: string, now: number = Date.now()): Record<string, StoredHold> {
  const all = readAll(scope);
  const live: Record<string, StoredHold> = {};
  for (const [k, h] of Object.entries(all)) if (h.endsAt > now) live[k] = h;
  if (Object.keys(live).length !== Object.keys(all).length) writeAll(scope, live);
  return live;
}

export function saveHold(scope: string, key: string, hold: StoredHold, now: number = Date.now()): void {
  writeAll(scope, { ...readHolds(scope, now), [key]: hold });
}

export function clearHold(scope: string, key: string, now: number = Date.now()): void {
  const rest = readHolds(scope, now);
  if (!(key in rest)) return;
  delete rest[key];
  writeAll(scope, rest);
}

/** One key's hold, if it is still running at `now` (review round 49). */
export function readHold(scope: string, key: string, now: number = Date.now()): StoredHold | null {
  return readHolds(scope, now)[key] ?? null;
}

/**
 * A screen's held paid run, as kept (review round 49): it ends when the run's window does (lostRunEndsAt), it is stopped
 * when the platform stopped it (timedOut), and busy when the route said another run holds it.
 */
export function holdOfRun(run: LostRun, busy = false): StoredHold {
  return { endsAt: lostRunEndsAt(run), pressedAt: run.pressedAt, ...(busy ? { busy: true } : {}), ...(run.timedOut ? { stopped: true } : {}) };
}

/** The run a kept hold stands for: pressed when it was, and its window ends at the same moment (lostRunEndsAt). */
export function runOfHold(h: StoredHold): LostRun {
  const pressedAt = h.pressedAt ?? h.endsAt - LOST_MARGIN_MS;
  return { pressedAt, budgetMs: Math.max(0, h.endsAt - LOST_MARGIN_MS - pressedAt), stopped: false, ...(h.stopped ? { timedOut: true } : {}) };
}

/** Keeps a held run under `key`, or (null) lets it go. */
export function keepRun(scope: string, key: string, run: LostRun | null, busy = false): void {
  if (run) saveHold(scope, key, holdOfRun(run, busy));
  else clearHold(scope, key);
}
