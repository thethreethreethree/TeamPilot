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
 *
 * A 504 or 408 is different (review round 48): the platform stopped the function at its maxDuration, so it never reached
 * the release of its run claim, and the next press is refused as busy until that claim goes stale. markLost marks such a
 * run `timedOut` and lengthens its window to the claim's, so every screen holds the button until the server has let go
 * of the run, and says so with stoppedRunLine instead of "may still be going".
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
  /** The loss itself says the function is no longer running (a 2xx cut off): it answered, and released its claim. */
  stopped: boolean;
  /** The platform stopped the function by timeout (504/408): it ended without releasing its claim (review round 48). */
  timedOut?: boolean;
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

/**
 * The run, marked with how its answer was lost. A timeout (504/408) on a route that takes a run claim is held until the
 * claim goes stale: its window grows by CLAIM_STALE_MARGIN_MS, so lostRunEndsAt is the press plus claimStaleMs plus
 * LOST_MARGIN_MS. `claimed` is false for a save whose route takes no claim: there a 504 only says the function ended.
 */
export function markLost(run: LostRun, status: number | null | undefined, claimed = true): LostRun {
  if (claimed && lossTimedOut(status)) {
    if (run.timedOut) return run;
    return { ...run, timedOut: true, budgetMs: run.budgetMs + CLAIM_STALE_MARGIN_MS };
  }
  return { ...run, stopped: run.stopped || lossStopped(status) };
}

/**
 * A streamed run cut off after its stream began (review round 48). The stream's 200 came before the run, so the cut-off
 * does not say the run finished, and the platform cutting a stream off at maxDuration stops the function before its
 * finally gives the claim back. So it is held like a timeout: until the claim goes stale, plus the margin.
 */
export function markStreamCutOff(run: LostRun, claimed = true): LostRun {
  return markLost(run, 504, claimed);
}

/**
 * What a held paid button says when the platform stopped its run (review round 48). `what` names the run ("The brief"),
 * `off` says what stays off ("Write stays off").
 */
export function stoppedRunLine(what: string, off: string, endsAt?: number, now: number = Date.now()): string {
  const line = `${what} stopped before it finished, so ${off} until the server has let go of that run, and nothing is paid for twice.`;
  // When the hold's end is known (review round 49), the line says when the button comes back, as the extensions do.
  return endsAt === undefined ? line : `${line} ${comesBackSentence(endsAt, now)}`;
}

/** The sentence a held line ends with to say when its button comes back (review round 49), as stoppedRunLine does. */
export function comesBackSentence(endsAt: number, now: number = Date.now()): string {
  return `It comes back ${backAtWords(endsAt, now)}.`;
}

/**
 * When a held button comes back, in words (review round 46): "in about a minute" when that is a minute or less away,
 * otherwise "by" the clock time, rounded up to the minute so it is never early.
 */
export function backAtWords(endsAt: number | undefined, now: number = Date.now()): string {
  if (endsAt === undefined || endsAt - now <= 60_000) return "in about a minute";
  const at = new Date(Math.ceil(endsAt / 60_000) * 60_000);
  return `by ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

/**
 * The hold after a busy answer (review round 46). The run holding the claim may be one the server started itself, which
 * can run for its holder window (`holderMaxS`, e.g. SESSION_RUN_HOLDER_MAX_S), longer than the pressed route's own
 * maxDuration. So the hold lasts that window from the press, plus the margin, rather than the press's shorter one. A
 * plain lost answer from the press keeps its own window.
 *
 * A timed-out run (review round 48) on a route whose claim is cleared by a holder's window (withAiRunClaim's
 * holderMaxSeconds) stays claimed until claimStaleMs(holderMaxS) from the press, so its hold lasts that long.
 */
export function holdForHolder(run: LostRun, holderMaxS: number): LostRun {
  const holderMs = run.timedOut ? claimStaleMs(holderMaxS) : holderMaxS * 1000;
  return { ...run, budgetMs: Math.max(run.budgetMs, holderMs) };
}

/**
 * How long a paid run's claim outlives its route's maxDuration before the next press clears it as left by a run that
 * died (review round 47). aiRunClaim's aiRunStaleMs is this, so the two never drift. A function the platform stops at
 * maxDuration (a 504) never reaches the claim's release, so its claim stays this long from the press.
 */
export const CLAIM_STALE_MARGIN_MS = 60_000;
export function claimStaleMs(maxDurationS: number): number {
  return maxDurationS * 1000 + CLAIM_STALE_MARGIN_MS;
}

/** A loss that says the platform stopped the function by timeout (504, 408): it ended without releasing its claim. */
export function lossTimedOut(status: number | null | undefined): boolean {
  return status === 504 || status === 408;
}

/** When a lost run has had time to finish: the press, plus the route's maxDuration, plus the margin (ms since epoch). */
export function lostRunEndsAt(run: LostRun): number {
  return run.pressedAt + run.budgetMs + LOST_MARGIN_MS;
}

/** Judge a read of the saved copy: a "none" before the route could have finished is "running". */
export function lostVerdict(read: LostRead, run: LostRun | null, now: number = Date.now()): LostVerdict {
  if (read !== "none" || !run || run.stopped) return read;
  return now < lostRunEndsAt(run) ? "running" : "none";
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

/**
 * Another press's run is still going (review round 43). The paid routes answer 409 with `building: true` when a run for
 * the same call already holds its claim: nothing was paid for, and the run already going will store its result. The
 * screen says the route's sentence and offers only a read-only Check again; pressing the paid button again from there
 * would pay twice once the first run had stored its result. Null for any other answer.
 */
export function busyRunSentence(status: number, body: unknown): string | null {
  if (status !== 409 || !body || typeof body !== "object") return null;
  const b = body as { building?: unknown; error?: unknown };
  if (b.building !== true) return null;
  return typeof b.error === "string" && b.error.trim() ? b.error.trim() : BUSY_RUN_LINE;
}

/** What a busy answer says when the route gave no sentence of its own (the same words as aiRunClaim's AI_RUN_BUSY). */
export const BUSY_RUN_LINE = "This is still being worked on. Check again in a minute.";
/** A busy run's read-back failed: the button stays held behind a Try again that only reads. */
export const BUSY_RUN_UNREAD =
  "Couldn't check whether the run already going has saved anything. Use Try again to read it before running another, so it is not run twice.";
/**
 * A busy run's read-back worked, after the pressed route's time, and showed nothing new. The run holding the claim may
 * be the server's own post-call run, which can go on longer than a press's route (sessionRunWindow), so "you can run
 * it now" was not always true: a press then gets the busy answer again and pays for nothing (review round 45).
 */
export const BUSY_RUN_NONE =
  "Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.";
