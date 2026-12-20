import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { inWindow } from "./briefWindow";
import { dayInZone } from "@/lib/datetime/dayOf";
import { readCompanyZone } from "@/lib/datetime/companyZone";
import { loadLines } from "../followThrough";
import type { CallLines } from "./playbook";

/**
 * A deal's latest phone/video sales calls with their current transcripts, for the AI reads over a whole deal (the
 * reviewer, the brief). Read through the CALLER's client — calls' and transcripts' RLS, the tree and hidden calls apply,
 * so an AI read only ever sees what this person may open. Newest first; at most `maxCalls`; the line budget is shared.
 * "failed" on any failed read (never a shorter deal passed off as the whole one).
 */
export const DEAL_CALLS = 5;
export const DEAL_LINES = 900;

export async function loadDealCalls(
  db: SupabaseClient,
  prospectId: string,
  // exclude (review 2026-11-28): calls to drop before the newest are picked (an agent's owner's hidden calls).
  // since (C-AI-05): only calls that started at or after this time (a brief's time frame, briefWindow.ts).
  opts: { maxCalls?: number; maxLines?: number; exclude?: (ids: string[]) => Promise<Set<string>>; since?: string } = {},
): Promise<{ calls: Array<CallLines & { version: number }>; linked: number } | "failed"> {
  const maxCalls = opts.maxCalls ?? DEAL_CALLS;
  const maxLines = opts.maxLines ?? DEAL_LINES;
  // Newest links first (review 2026-12-14): oldest-first with a cap of 200 meant a deal past 200 calls was read from
  // calls 196-200 forever, and its brief never went stale. Links are append-only and unique per call.
  const { data: links, error: lErr } = await db.from("remote_prospect_calls").select("session_id").eq("prospect_id", prospectId).order("id", { ascending: false }).limit(200);
  if (lErr) return "failed";
  const ids = ((links ?? []) as Array<{ session_id: string }>).map((l) => l.session_id);
  if (!ids.length) return { calls: [], linked: 0 };
  let keep = ids;
  if (opts.exclude) {
    try {
      const drop = await opts.exclude(ids);
      keep = ids.filter((id) => !drop.has(id));
    } catch {
      return "failed"; // a check that couldn't run never lets every call through
    }
  }
  const calls = await loadCallsByIds(db, keep, { maxCalls, maxLines, since: opts.since });
  return calls === "failed" ? "failed" : { calls, linked: ids.length };
}

/**
 * The newest `maxCalls` phone/video sales calls among `ids`, with their current transcripts (the line budget shared).
 * Loads transcripts only for the calls kept. The deal reads above and the MCP account ask (several deals) both use it.
 */
export async function loadCallsByIds(
  db: SupabaseClient,
  ids: string[],
  opts: { maxCalls?: number; maxLines?: number; since?: string } = {},
): Promise<Array<CallLines & { version: number }> | "failed"> {
  const maxCalls = opts.maxCalls ?? DEAL_CALLS;
  const maxLines = opts.maxLines ?? DEAL_LINES;
  if (!ids.length) return [];
  const { data: sess, error: sErr } = await db.from("coaching_sessions").select("id, company_id, started_at, audio_started_at, context, session_kind").in("id", ids).order("started_at", { ascending: false });
  if (sErr) return "failed";
  const usable = ((sess ?? []) as Array<{ id: string; company_id?: string | null; started_at: string; audio_started_at: string | null; context: string | null; session_kind: string | null }>)
    .filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales") && inWindow(s.started_at, opts.since))
    .slice(0, maxCalls);
  const perCall = Math.max(60, Math.floor(maxLines / Math.max(1, usable.length)));
  // Each call's day in the company's zone (review 2026-12-20): the prompts label calls by day, and an evening call west
  // of UTC was dated the next day. A failed zone read keeps the UTC day and says so in the log; it never fails the read.
  const zone = await readCompanyZone(db, usable[0]?.company_id, "deal calls");
  const calls: Array<CallLines & { version: number }> = [];
  for (const s of usable) {
    const loaded = await loadLines(db, s.id, audioBaseIso(s.started_at, s.audio_started_at) ?? s.started_at);
    if (loaded === null) return "failed";
    if (loaded.lines.length) calls.push({ sessionId: s.id, startedAt: s.started_at, day: dayInZone(s.started_at, zone), version: loaded.version, lines: loaded.lines.slice(0, perCall) });
  }
  return calls;
}

