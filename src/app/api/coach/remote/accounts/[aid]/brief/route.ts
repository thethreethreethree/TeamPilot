import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { AccountReadError } from "@/lib/coach/remote/revenue/accounts";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { loadCallsByIds } from "@/lib/coach/remote/revenue/dealCalls";
import { ACCOUNT_CALLS, ACCOUNT_LINES, accountBasisKey, basisSessions, type AccountBriefBody } from "@/lib/coach/remote/revenue/accountBrief";
import { writeAccountBrief } from "@/lib/coach/remote/revenue/accountBriefRun";
import { briefVerdicts } from "@/lib/coach/remote/revenue/briefAccess";
import { alertChurnRisk } from "@/lib/coach/remote/revenue/churnRisk";
import { inWindow, sinceFromRequest } from "@/lib/coach/remote/revenue/briefWindow";

export const maxDuration = 90;

/**
 * /api/coach/remote/accounts/:aid/brief — the account brief (revenue Phase 12a, 0409; Gong F13.4, F21.2).
 *   GET  → { brief, stale, createdAt } — the latest brief, and whether the account's calls changed since.
 *   POST → write one now from the account's newest calls (once per basis).
 * The account and its calls are opened through the CALLER's client (accounts', prospects', calls' and transcripts'
 * RLS, the tree, hidden calls). Stored with the service role after those reads; every point cites a line. A brief is
 * readable only by someone who can open every call it read (0411's read rule), so each reader sees the newest brief
 * their own access allows.
 * ?window=30|90|180 (C-AI-05): read only the account's calls from that many days back (briefWindow.ts). Any other value
 * is a 400.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many recent briefs the any-frame fallback looks through for one this reader may open. */
const FALLBACK_BRIEFS = 20;
const MISSING = new Set(["PGRST205", "42P01"]);

/**
 * The account's newest phone/video sales calls the caller may hear, with transcripts — chosen straight from the call
 * links of the deals they can see, newest first (review 2026-11-30: the display timeline is capped and crowded by deal
 * changes and to-dos, and older code cut to 8 before dropping in-person calls). Every read through the caller's client;
 * ids go 150 a request (the URL limit). null when the account isn't theirs; throws AccountReadError on a failed read.
 */
async function accountCalls(db: SupabaseClient, aid: string, since?: string): Promise<{ linked: number; calls: Awaited<ReturnType<typeof loadCallsByIds>> } | null> {
  const { data: acc, error: aErr } = await db.from("accounts_current").select("id").eq("id", aid).maybeSingle();
  if (aErr) throw new AccountReadError(`account: ${aErr.message}`);
  if (!acc) return null;
  // Review 2026-12-14: `.limit(500)` on random uuids dropped an arbitrary set of a large account's deals, and the brief's
  // newest calls and its staleness check read only the rest. Every deal now, paged.
  const { data: ds, error: dErr } = await fetchAllPagedResult<{ id: string }>((from, to) => db.from("remote_prospects_current").select("id").eq("account_id", aid).order("id").range(from, to), { label: "account deals" });
  if (dErr) throw new AccountReadError(`deals: ${dErr.message}`);
  const dealIds = ((ds ?? []) as Array<{ id: string }>).map((d) => String(d.id));
  const ids: string[] = [];
  for (let i = 0; i < dealIds.length; i += 150) {
    const links = await fetchAllPagedResult<{ id: number; session_id: string }>((from, to) => db.from("remote_prospect_calls").select("id, session_id").in("prospect_id", dealIds.slice(i, i + 150)).order("id").range(from, to));
    if (links.error) throw new AccountReadError(`call links: ${links.error.message}`);
    for (const l of links.data ?? []) ids.push(String(l.session_id));
  }
  const unique = [...new Set(ids)];
  type S = { id: string; started_at: string; context: string | null; session_kind: string | null };
  const sessions: S[] = [];
  for (let i = 0; i < unique.length; i += 150) {
    const { data, error } = await db.from("coaching_sessions").select("id, started_at, context, session_kind").in("id", unique.slice(i, i + 150));
    if (error) throw new AccountReadError(`calls: ${error.message}`);
    sessions.push(...((data ?? []) as S[]));
  }
  const newest = sessions
    .filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales") && inWindow(s.started_at, since))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, ACCOUNT_CALLS)
    .map((s) => s.id);
  const calls = await loadCallsByIds(db, newest, { maxCalls: ACCOUNT_CALLS, maxLines: ACCOUNT_LINES });
  return { linked: unique.length, calls };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-brief", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: acc, error: accErr } = await db.from("accounts").select("id").eq("id", aid).maybeSingle();
  // A failed read is not "no such account" (review 2026-12-14).
  if (accErr) {
    console.error(`[account-brief] account read failed account=${aid}: ${accErr.message}`);
    return NextResponse.json({ error: "Couldn't read this account." }, { status: 500 });
  }
  if (!acc) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  // The calls in the chosen frame first (Accounts review 2026-12-21): the brief written from exactly these calls is
  // the one for this frame, as currentDealBrief does for a deal. Before, the newest brief of any frame was shown under
  // every frame, flagged stale against calls it never covered, and an older brief this reader could open was hidden
  // behind a newer one they couldn't.
  let ac: Awaited<ReturnType<typeof accountCalls>>;
  try {
    ac = await accountCalls(db, aid, frame.since);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  }
  if (!ac || ac.calls === "failed") return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  const basis = accountBasisKey(ac.calls);
  // A stored brief this reader may see: none of the calls it quotes hidden from them, and every one theirs to open
  // (briefAccess.ts, the one verdict shared with Pulse).
  // The newest few (supervisor 2026-12-21): with only the newest of any frame read, a reader shut out of that one was
  // told "no brief" while an older one they could open sat behind it. One verdict call covers them all.
  const readable = async (exact: boolean): Promise<{ basis: string; brief: unknown; created_at: string } | null | "missing" | "failed"> => {
    let q = db.from("account_briefs").select("id, basis, brief, created_at").eq("account_id", aid);
    if (exact) q = q.eq("basis", basis);
    const { data, error } = await q.order("id", { ascending: false }).limit(exact ? 1 : FALLBACK_BRIEFS);
    if (error) {
      if (MISSING.has(String(error.code))) return "missing";
      console.error(`[account-brief] read failed account=${aid}: ${error.message}`);
      return "failed";
    }
    const rows = (data ?? []) as Array<{ basis: string; brief: unknown; created_at: string }>;
    if (!rows.length) return null;
    try {
      const ok = await briefVerdicts(db, createAdminClient(), ctx.userId, rows.map((r) => basisSessions(String(r.basis))));
      const i = ok.findIndex((v) => v === true);
      return i >= 0 ? rows[i]! : null;
    } catch {
      return "failed";
    }
  };
  let found = await readable(true);
  if (found === null) found = await readable(false);
  if (found === "missing") return NextResponse.json({ available: false });
  if (found === "failed") return NextResponse.json({ error: "Couldn't read this account's brief." }, { status: 500 });
  if (!found) return NextResponse.json({ available: true, brief: null });
  return NextResponse.json({ available: true, brief: found.brief as AccountBriefBody, createdAt: found.created_at, stale: found.basis !== basis });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-brief-run", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: acc, error: accErr } = await db.from("accounts").select("id, company_id").eq("id", aid).maybeSingle();
  // A failed read is not "no such account" (review 2026-12-14).
  if (accErr) {
    console.error(`[account-brief] account read failed account=${aid}: ${accErr.message}`);
    return NextResponse.json({ error: "Couldn't read this account." }, { status: 500 });
  }
  if (!acc) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  let ac: Awaited<ReturnType<typeof accountCalls>>;
  try {
    ac = await accountCalls(db, aid, frame.since);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  }
  if (!ac || ac.calls === "failed") return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  if (!ac.linked) return NextResponse.json({ error: "Link calls to this account's deals first — the brief is read from its calls." }, { status: 409 });
  if (!ac.calls.length && frame.since) return NextResponse.json({ error: "No call with a transcript in this time frame — pick a longer one." }, { status: 409 });
  if (!ac.calls.length) return NextResponse.json({ error: "This account's calls have no transcripts yet." }, { status: 409 });
  const r = await writeAccountBrief(createAdminClient(), { companyId: String(acc.company_id), accountId: aid, actorId: ctx.userId, aiCompanyId: ctx.companyId, calls: ac.calls });
  if (r === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
  if (r === "unusable") return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
  if (r === "failed") return NextResponse.json({ error: "The brief couldn't be saved — try again." }, { status: 500 });
  // C-ACCT-07 (0477): a new brief that moves a customer into At risk tells the reps on its deals. Never fails the brief.
  if (!r.stored) await alertChurnRisk(createAdminClient(), { companyId: String(acc.company_id), accountId: aid, actorId: ctx.userId });
  return NextResponse.json({ brief: r.brief, createdAt: r.createdAt, stale: false });
}
