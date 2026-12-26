import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { AccountReadError } from "@/lib/coach/remote/revenue/accounts";
import { accountBasisKey, basisSessions, type AccountBriefBody } from "@/lib/coach/remote/revenue/accountBrief";
import { accountCalls } from "@/lib/coach/remote/revenue/accountCalls";
import { writeAccountBrief } from "@/lib/coach/remote/revenue/accountBriefRun";
import { briefVerdicts } from "@/lib/coach/remote/revenue/briefAccess";
import { alertChurnRisk } from "@/lib/coach/remote/revenue/churnRisk";
import { sinceFromRequest } from "@/lib/coach/remote/revenue/briefWindow";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { accountBriefRunKey } from "@/lib/coach/paidRunKeys";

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
 * The write holds a run claim per account and basis (sweep 2026-12-26): a second press while the first is still being
 * written is a 409 `building`, never paid twice; once it is saved, a press returns the stored brief.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many recent briefs the any-frame fallback looks through for one this reader may open. */
const FALLBACK_BRIEFS = 20;
const MISSING = new Set(["PGRST205", "42P01"]);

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
  const calls = ac.calls;
  return withAiRunClaim({ key: accountBriefRunKey(aid, accountBasisKey(calls)), companyId: String(acc.company_id), maxDurationSeconds: maxDuration, label: "account-brief" }, async () => {
    const r = await writeAccountBrief(createAdminClient(), { companyId: String(acc.company_id), accountId: aid, actorId: ctx.userId, aiCompanyId: ctx.companyId, calls });
    if (r === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
    if (r === "unusable") return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
    if (r === "failed") return NextResponse.json({ error: "The brief couldn't be saved — try again." }, { status: 500 });
    // C-ACCT-07 (0477): a new brief that moves a customer into At risk tells the reps on its deals. Never fails the brief.
    if (!r.stored) await alertChurnRisk(createAdminClient(), { companyId: String(acc.company_id), accountId: aid, actorId: ctx.userId });
    return NextResponse.json({ brief: r.brief, createdAt: r.createdAt, stale: false });
  });
}
