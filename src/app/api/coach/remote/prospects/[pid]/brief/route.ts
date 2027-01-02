import { NextRequest, NextResponse } from "next/server";
import { DEAL_JUST_ERASED_LINE } from "@/lib/coach/remote/revenue/dealEraseWait";
import { readStepDecisions } from "@/lib/coach/remote/revenue/dealSteps";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { basisKey } from "@/lib/coach/remote/revenue/dealBrief";
import { currentDealBrief } from "@/lib/coach/remote/revenue/dealDryRun";
import { writeDealBrief } from "@/lib/coach/remote/revenue/dealBriefRun";
import { sinceFromRequest } from "@/lib/coach/remote/revenue/briefWindow";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { dealBriefRunKey } from "@/lib/coach/paidRunKeys";

export const maxDuration = 90;

/**
 * /api/coach/remote/prospects/:pid/brief — the deal brief (revenue Phase 3c, 0374; Gong F20.3 Briefs, F20.4 suggested
 * updates).
 *   GET  → { brief, stale, createdAt } — the latest brief, and whether the deal's calls changed since (a new call or a
 *          corrected transcript), so the page can offer a fresh one.
 *   POST → write a brief now from the deal's latest calls (once per basis: the same calls and versions return the
 *          stored one).
 * The deal and its calls are opened through the CALLER's client (prospects', calls' and transcripts' RLS, the tree,
 * hidden calls). The brief is stored with the service role after those reads; every point cites a line (dealBrief.ts).
 * ?window=30|90|180 (C-AI-05): read only the calls from that many days back (briefWindow.ts); the brief for those calls
 * is found again by the same frame. Any other value is a 400.
 * The write holds a run claim per deal and basis (sweep 2026-12-26): a second press while the first is still being
 * written is a 409 `building`, never paid twice; once it is saved, a press returns the stored brief.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** R20b: when each of the deal's calls happened, so a next step can say which call it came from. */
const callDates = (calls: Array<{ sessionId: string; startedAt: string }>) => Object.fromEntries(calls.map((c) => [c.sessionId, c.startedAt]));

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-brief", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: deal, error: dErr } = await db.from("remote_prospects").select("id").eq("id", pid).maybeSingle();
  if (dErr) return NextResponse.json({ error: "Couldn't read this deal." }, { status: 500 });
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  // A brief quotes the calls it was written from (its basis). If any of them is hidden from this reader now, the brief
  // isn't theirs to read: they get none, and may write one from the calls they can hear (readableDealBrief, the one rule).
  // The brief for the deal's calls as they are now, else the newest (stale) — currentDealBrief, the one rule shared with
  // the step decisions route.
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const dc = await loadDealCalls(db, pid, { since: frame.since });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read this deal's calls." }, { status: 500 });
  const data = await currentDealBrief(db, createAdminClient(), pid, ctx.userId, basisKey(dc.calls));
  if (data === "missing") return NextResponse.json({ available: false });
  if (data === "failed") return NextResponse.json({ error: "Couldn't read this deal's brief." }, { status: 500 });
  if (!data) return NextResponse.json({ available: true, brief: null });
  // R20a: what was decided on each next step; a failed read is null (the panel says it can't tell), never "nothing decided".
  const steps = await readStepDecisions(db, data.id);
  return NextResponse.json({ available: true, brief: data.brief, briefId: data.id, steps: steps === "failed" ? null : steps, callDates: callDates(dc.calls), createdAt: data.createdAt, stale: data.stale });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-brief-run", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: deal, error: dErr } = await db.from("remote_prospects").select("id, company_id").eq("id", pid).maybeSingle();
  if (dErr) return NextResponse.json({ error: "Couldn't read this deal." }, { status: 500 });
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const dc = await loadDealCalls(db, pid, { since: frame.since });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read this deal's calls." }, { status: 500 });
  if (!dc.linked) return NextResponse.json({ error: "Link calls to this deal first — the brief is read from its calls." }, { status: 409 });
  if (!dc.calls.length && frame.since) return NextResponse.json({ error: "No call with a transcript in this time frame — pick a longer one." }, { status: 409 });
  if (!dc.calls.length) return NextResponse.json({ error: "This deal's calls have no transcripts yet." }, { status: 409 });
  const calls = dc.calls;
  return withAiRunClaim({ key: dealBriefRunKey(pid, basisKey(calls)), companyId: String(deal.company_id), maxDurationSeconds: maxDuration, label: "deal-brief" }, async () => {
    const r = await writeDealBrief(createAdminClient(), { companyId: deal.company_id, prospectId: pid, actorId: ctx.userId, aiCompanyId: ctx.companyId, calls });
    if (r === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
    if (r === "unusable") return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
    if (r === "just_erased") return NextResponse.json({ error: DEAL_JUST_ERASED_LINE }, { status: 409 });
    if (r === "failed") return NextResponse.json({ error: "The brief couldn't be saved — try again." }, { status: 500 });
    // Always read: a stored brief (same calls) keeps its decisions, and one another request saved a moment earlier may
    // already have some; a brand-new brief reads as none.
    const steps = await readStepDecisions(db, r.id);
    return NextResponse.json({ brief: r.brief, briefId: r.id, steps: steps === "failed" ? null : steps, callDates: callDates(calls), createdAt: r.createdAt, stale: false });
  });
}
