/**
 * The time frame a deal or account brief reads (Gong gap C-AI-05). A brief always reads the newest calls, up to its cap
 * (5 for a deal, ACCOUNT_CALLS for an account); a time frame keeps only the calls that started inside it, so a brief can
 * be about the last month of a long deal rather than whatever its newest calls happen to be. "all" is the brief as it
 * always was. The brief is stored by the calls it read (its basis), so a framed brief is found again by the same frame.
 */
export const BRIEF_WINDOWS = ["all", "30", "90", "180"] as const;
export type BriefWindow = (typeof BRIEF_WINDOWS)[number];

export const BRIEF_WINDOW_WORD: Record<BriefWindow, string> = { all: "Newest calls", "30": "Last 30 days", "90": "Last 90 days", "180": "Last 6 months" };

/** The ?window= value: missing is "all"; anything not on the list is null (the route answers 400). Pure. */
export function parseBriefWindow(v: string | null | undefined): BriefWindow | null {
  if (v == null || v === "") return "all";
  return (BRIEF_WINDOWS as readonly string[]).includes(v) ? (v as BriefWindow) : null;
}

/** The earliest call start a frame keeps, as an ISO time; undefined for "all". Pure. */
export function windowSince(w: BriefWindow, now: Date): string | undefined {
  return w === "all" ? undefined : new Date(now.getTime() - Number(w) * 86_400_000).toISOString();
}

/** Whether a call that started at `startedAt` is inside the frame (no frame keeps everything). Pure. */
export const inWindow = (startedAt: string, since: string | undefined): boolean => !since || Date.parse(startedAt) >= Date.parse(since);

/** A route's ?window=, as the earliest call start, or null for a value not on the list. */
export function sinceFromRequest(url: URL, now = new Date()): { since: string | undefined } | null {
  const w = parseBriefWindow(url.searchParams.get("window"));
  return w === null ? null : { since: windowSince(w, now) };
}
