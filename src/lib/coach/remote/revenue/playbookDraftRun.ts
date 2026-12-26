import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { playbookDraftCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { hiddenFrom, NO_VIEWER } from "@/lib/coach/remote/hidePhrases";
import { numberedTranscript } from "../followThrough";
import { loadCallsByIds } from "./dealCalls";
import {
  DRAFT_LOST_DEALS,
  DRAFT_LOST_LINES,
  DRAFT_MIN_WON,
  DRAFT_SCAN_DEALS,
  DRAFT_SYSTEM,
  DRAFT_WINDOW_DAYS,
  DRAFT_WON_DEALS,
  DRAFT_WON_LINES,
  draftMessage,
  parseDraft,
  tooFewSentence,
  type DraftCall,
  type DraftSample,
  type Outcome,
} from "./playbookDraft";

/**
 * Draft a playbook from your won deals (Gong C-PLAT-04 (2026-12-26)): the reads and the run, for its route.
 *
 *   mayDraft    — the database's is_sales_coach_manager(), the authority deal_playbooks' insert policy uses, read
 *                 through the caller's client and consumed as its verdict (CLAUDE.md §2.2). Only someone who may set the
 *                 playbook may draft one.
 *   gatherDraft — the company's won and lost deals whose latest call is in the last DRAFT_WINDOW_DAYS, read through the
 *                 CALLER's client (deals', call links' and calls' RLS, the tree, calls hidden from this viewer). It is a
 *                 text read across many customers' calls that becomes the whole company's playbook, so any call with a
 *                 phrase hide or a private mark is left out too, whoever is reading (hiddenFrom with NO_VIEWER, the
 *                 strict set). The latest call on each deal is read; a call linked to both a won and a lost deal is left
 *                 out, because it can't be counted for either.
 *   draftGet    — free, no AI: the sample a draft would read, and whether there is enough of it.
 *   draftPost   — on a press only: one paid run held by a run claim (a second press while it runs is a 409 `building`,
 *                 nothing paid twice), metered as its own engine. Never stored; the draft becomes the playbook only
 *                 through the playbooks route's custom POST.
 */
export const DRAFT_MAX_S = 120;

/** The run claim's key: the asker, so one draft runs at a time for each person. Never a customer's words. */
export function draftClaimKey(userId: string): string {
  return `playbook-draft:${userId}`;
}

/** A one-way hash of the calls a draft read (call:version), for the log. Never a customer's words. */
export function draftBasis(calls: Array<{ sessionId: string; version?: number }>): string {
  const basis = calls.map((c) => `${c.sessionId}:${c.version ?? 0}`).sort().join(",");
  return createHash("sha256").update(basis).digest("hex").slice(0, 16);
}

type Ctx = { userId: string; companyId: string };
export type Gathered = { won: DraftCall[]; lost: DraftCall[]; sample: DraftSample };

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });
const DAY = 86_400_000;
export const READ_FAILED = "Couldn't read your won and lost deals, so nothing was run. Try again.";
export const NOT_A_MANAGER = "Only a manager or admin can draft the playbook.";

/** The playbook write's own role verdict, through the caller's client: true, false, or "failed". */
export async function mayDraft(db: SupabaseClient): Promise<boolean | "failed"> {
  const r = await db.rpc("is_sales_coach_manager");
  if (r.error) return "failed";
  return r.data === true;
}

type DealRow = { id: string; status: string; last_call_at: string | null };

export async function gatherDraft(db: SupabaseClient, now: number = Date.now()): Promise<Gathered | "failed"> {
  try {
    const since = new Date(now - DRAFT_WINDOW_DAYS * DAY).toISOString();
    const { data, error } = await db
      .from("remote_prospects_current")
      .select("id, status, last_call_at")
      .in("status", ["won", "lost"])
      .gte("last_call_at", since)
      .order("last_call_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1000);
    if (error) throw new Error(`deals: ${error.message}`);
    const rows = ((data ?? []) as DealRow[]).map((r) => ({ ...r, id: String(r.id) }));
    const wonAll = rows.filter((r) => r.status === "won");
    const lostAll = rows.filter((r) => r.status === "lost");
    const scan = [...wonAll.slice(0, DRAFT_SCAN_DEALS), ...lostAll.slice(0, DRAFT_SCAN_DEALS)];
    const outcomeOf = new Map<string, Outcome>(scan.map((r) => [r.id, r.status as Outcome]));
    const links = scan.length
      ? await fetchAllPagedIn<{ prospect_id: string; session_id: string }>(
          scan.map((r) => r.id),
          (chunk, f, t) => db.from("remote_prospect_calls").select("prospect_id, session_id, id").in("prospect_id", chunk).order("id", { ascending: true }).range(f, t),
          { label: "draft call links", maxRows: 20_000 },
        )
      : [];
    // A call linked to a won and a lost deal can't be counted for either, so it is left out.
    const sides = new Map<string, Set<Outcome>>();
    for (const l of links) {
      const o = outcomeOf.get(String(l.prospect_id));
      if (o) (sides.get(String(l.session_id)) ?? sides.set(String(l.session_id), new Set()).get(String(l.session_id))!).add(o);
    }
    const ids = [...sides.keys()].filter((s) => sides.get(s)!.size === 1);
    const hidden = ids.length ? await hiddenFrom(createAdminClient(), ids, NO_VIEWER) : new Set<string>();
    const open = ids.filter((s) => !hidden.has(s));
    const sessions = open.length
      ? await fetchAllPagedIn<{ id: string; started_at: string; context: string | null; session_kind: string | null }>(
          open,
          (chunk, f, t) => db.from("coaching_sessions").select("id, started_at, context, session_kind").in("id", chunk).order("id").range(f, t),
          { label: "draft calls" },
        )
      : [];
    // The window holds per call, not only per deal: when a deal's newest call is hidden, an older call on it must still be
    // inside the window the screen names (cross-exam round 58).
    const inWindow = (at: string) => Date.parse(at) >= now - DRAFT_WINDOW_DAYS * DAY;
    const startedAt = new Map(
      sessions.filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales") && inWindow(s.started_at)).map((s) => [String(s.id), s.started_at]),
    );
    const callsOf = new Map<string, string[]>();
    for (const l of links) {
      const s = String(l.session_id);
      if (!startedAt.has(s)) continue;
      const list = callsOf.get(String(l.prospect_id)) ?? [];
      if (!list.includes(s)) list.push(s);
      callsOf.set(String(l.prospect_id), list);
    }
    // The latest call on each deal, newest deals first; a call already read for one deal is not read again for another.
    const used = new Set<string>();
    const pick = (deals: DealRow[], max: number) => {
      const out: Array<{ dealId: string; sessionId: string }> = [];
      for (const d of deals) {
        if (out.length >= max) break;
        const latest = (callsOf.get(d.id) ?? []).filter((s) => !used.has(s)).sort((a, b) => startedAt.get(b)!.localeCompare(startedAt.get(a)!) || a.localeCompare(b))[0];
        if (!latest) continue;
        used.add(latest);
        out.push({ dealId: d.id, sessionId: latest });
      }
      return out;
    };
    const load = async (chosen: Array<{ dealId: string; sessionId: string }>, outcome: Outcome, maxLines: number): Promise<DraftCall[]> => {
      if (!chosen.length) return [];
      const calls = await loadCallsByIds(db, chosen.map((c) => c.sessionId), { maxCalls: chosen.length, maxLines });
      if (calls === "failed") throw new Error(`${outcome} transcripts`);
      const dealOf = new Map(chosen.map((c) => [c.sessionId, c.dealId]));
      return calls.map((c) => ({ ...c, dealId: dealOf.get(c.sessionId)!, outcome }));
    };
    const won = await load(pick(wonAll.slice(0, DRAFT_SCAN_DEALS), DRAFT_WON_DEALS), "won", DRAFT_WON_LINES);
    const lost = await load(pick(lostAll.slice(0, DRAFT_SCAN_DEALS), DRAFT_LOST_DEALS), "lost", DRAFT_LOST_LINES);
    return { won, lost, sample: { won: won.length, lost: lost.length, calls: won.length + lost.length } };
  } catch (e) {
    console.error(`[playbook-draft] read failed: ${e instanceof Error ? e.message : String(e)}`);
    return "failed";
  }
}

/** The role check, said once for both handlers: a Response to return, or null to go on. */
async function refuseUnlessManager(db: SupabaseClient, ctx: Ctx): Promise<NextResponse | null> {
  const verdict = await mayDraft(db);
  if (verdict === "failed") {
    console.error(`[playbook-draft] role check failed company=${ctx.companyId}`);
    return fail("Couldn't check whether you can draft the playbook. Try again.", 500);
  }
  return verdict ? null : fail(NOT_A_MANAGER, 403);
}

/** GET: free. The sample a draft would read and whether it is enough. */
export async function draftGet(db: SupabaseClient, ctx: Ctx) {
  const refused = await refuseUnlessManager(db, ctx);
  if (refused) return refused;
  const g = await gatherDraft(db);
  if (g === "failed") return fail("Couldn't read your won and lost deals.", 500);
  const enough = g.sample.won >= DRAFT_MIN_WON;
  return NextResponse.json({ sample: g.sample, minWon: DRAFT_MIN_WON, canDraft: enough, ...(enough ? {} : { tooFew: tooFewSentence(g.sample) }) });
}

/** POST: on a press. The sample's calls → one claimed, metered run → cited, counted elements and patterns. Nothing stored. */
export async function draftPost(db: SupabaseClient, ctx: Ctx) {
  const refused = await refuseUnlessManager(db, ctx);
  if (refused) return refused;
  const g = await gatherDraft(db);
  if (g === "failed") return fail(READ_FAILED, 500);
  if (g.sample.won < DRAFT_MIN_WON) return fail(tooFewSentence(g.sample), 409, { tooFew: true, sample: g.sample });
  const calls = [...g.won, ...g.lost];
  return withAiRunClaim({ key: draftClaimKey(ctx.userId), companyId: ctx.companyId, maxDurationSeconds: DRAFT_MAX_S, label: "playbook-draft" }, async () => {
    // A model call that throws is said in a sentence, never an empty 500 the screen must read as "may still be running".
    let ai: Awaited<ReturnType<typeof playbookDraftCoach>>;
    try {
      ai = await playbookDraftCoach({ companyId: ctx.companyId, systemPrompt: DRAFT_SYSTEM + CONVERSATION_IS_DATA, userMessage: draftMessage(calls, numberedTranscript), sessionId: calls[0]!.sessionId });
    } catch (err) {
      if (err instanceof LlmError) return fail(llmPublicMessage(err), err.kind === "rate_limit" ? 429 : 502, { kind: err.kind });
      console.error(`[playbook-draft] run failed basis=${draftBasis(calls)}:`, err);
      return fail("Couldn't draft the playbook, and nothing was saved. Try again.", 500);
    }
    if (ai.suppressed) return fail("The coach isn't answering on this account right now.", 409);
    const draft = ai.text.trim() ? parseDraft(ai.text, calls) : null;
    if (!draft) return fail("The draft didn't come back usable, and nothing was saved. Try again.", 502);
    return NextResponse.json({ draft, sample: g.sample, writtenAt: new Date().toISOString() });
  });
}
