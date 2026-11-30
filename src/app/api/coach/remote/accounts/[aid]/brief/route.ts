import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { AccountReadError, accountDetail } from "@/lib/coach/remote/revenue/accounts";
import { loadCallsByIds } from "@/lib/coach/remote/revenue/dealCalls";
import { ACCOUNT_CALLS, ACCOUNT_LINES, basisKey, basisSessions, type AccountBriefBody } from "@/lib/coach/remote/revenue/accountBrief";
import { writeAccountBrief } from "@/lib/coach/remote/revenue/accountBriefRun";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

export const maxDuration = 90;

/**
 * /api/coach/remote/accounts/:aid/brief — the account brief (revenue Phase 12a, 0409; Gong F13.4, F21.2).
 *   GET  → { brief, stale, createdAt } — the latest brief, and whether the account's calls changed since.
 *   POST → write one now from the account's newest calls (once per basis).
 * The account and its calls are opened through the CALLER's client (accounts', prospects', calls' and transcripts'
 * RLS, the tree, hidden calls). Stored with the service role after those reads; every point cites a line.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING = new Set(["PGRST205", "42P01"]);

/** The account (or null) and its newest calls the caller may hear, with transcripts. */
async function accountCalls(db: SupabaseClient, aid: string) {
  const d = await accountDetail(db, aid);
  if (!d) return null;
  const ids = [...new Set(d.timeline.filter((i) => i.kind === "call").map((i) => (i as { sessionId: string }).sessionId))];
  const calls = await loadCallsByIds(db, ids, { maxCalls: ACCOUNT_CALLS, maxLines: ACCOUNT_LINES });
  return { linked: ids.length, calls };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-brief", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: acc } = await db.from("accounts").select("id").eq("id", aid).maybeSingle();
  if (!acc) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const { data, error } = await db.from("account_briefs").select("basis, brief, created_at").eq("account_id", aid).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ available: false });
    console.error(`[account-brief] read failed account=${aid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read this account's brief." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ available: true, brief: null });
  // A brief quotes the calls it read; if any is hidden from this reader now, it isn't theirs to read (the deal brief's rule).
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(createAdminClient(), basisSessions(String(data.basis)), ctx.userId);
  } catch {
    return NextResponse.json({ error: "Couldn't read this account's brief." }, { status: 500 });
  }
  if (hidden.size) return NextResponse.json({ available: true, brief: null });
  let ac: Awaited<ReturnType<typeof accountCalls>>;
  try {
    ac = await accountCalls(db, aid);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  }
  if (!ac || ac.calls === "failed") return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  return NextResponse.json({ available: true, brief: data.brief as AccountBriefBody, createdAt: data.created_at, stale: basisKey(ac.calls) !== data.basis });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-brief-run", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: acc } = await db.from("accounts").select("id, company_id").eq("id", aid).maybeSingle();
  if (!acc) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  let ac: Awaited<ReturnType<typeof accountCalls>>;
  try {
    ac = await accountCalls(db, aid);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  }
  if (!ac || ac.calls === "failed") return NextResponse.json({ error: "Couldn't read this account's calls." }, { status: 500 });
  if (!ac.linked) return NextResponse.json({ error: "Link calls to this account's deals first — the brief is read from its calls." }, { status: 409 });
  if (!ac.calls.length) return NextResponse.json({ error: "This account's calls have no transcripts yet." }, { status: 409 });
  const r = await writeAccountBrief(createAdminClient(), { companyId: String(acc.company_id), accountId: aid, actorId: ctx.userId, aiCompanyId: ctx.companyId, calls: ac.calls });
  if (r === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
  if (r === "unusable") return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
  if (r === "failed") return NextResponse.json({ error: "The brief couldn't be saved — try again." }, { status: 500 });
  return NextResponse.json({ brief: r.brief, createdAt: r.createdAt, stale: false });
}
