import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { dealDraftRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { dealRisk, riskWords } from "@/lib/coach/remote/dealRisk";
import { draftText, draftWithLinks } from "@/lib/coach/remote/engage/draft";
import { listProspects } from "@/lib/coach/remote/prospects";
import { AccountReadError, contactsOfDeal } from "@/lib/coach/remote/revenue/accounts";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { readRiskLimits } from "@/lib/coach/remote/revenue/riskLimits";
import { companyTimeZone, dayIn } from "@/lib/coach/remote/revenue/daily";
import { rescueQuestion, rescueReasons } from "@/lib/coach/remote/revenue/rescueDraft";

/**
 * POST /api/coach/remote/prospects/:pid/rescue-draft { contactId? } → { draft, citations, sessionIds, reasons } | { draft: null, suppressed }
 * Gong gap C-AI-14 (Deal Rescue): an email to re-engage a slipping deal, written from the deal's newest calls (up to 5,
 * with transcripts) through Ask Coach as the asker — calls' RLS, the tree and hidden calls apply. The "why" is the deal's
 * own warnings at the company's limits (dealRisk, consumed); only an open deal with a warning an email can answer
 * (rescueReasons) is drafted for. Nothing is sent or saved (§3.3). Errors are said, never an empty draft.
 * The draft holds a claim while it is written (askRunKey.dealDraftRunKey, aiRunClaim): the same deal and contact
 * pressed again while it runs is a 409 with `building: true`, and nothing is paid for twice.
 */
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ contactId: z.string().regex(UUID).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "rescue-draft", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());

  const deals = await listProspects(db, undefined, { companyId: ctx.companyId, ids: [pid] });
  if (deals === null) return NextResponse.json({ error: "Couldn't open this deal — try again." }, { status: 500 });
  const deal = deals.find((d) => d.id === pid);
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  let limits;
  try {
    limits = (await readRiskLimits(db, ctx.companyId)).limits;
  } catch (e) {
    console.error(`[rescue-draft] limits read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read the warning limits — try again." }, { status: 500 });
  }
  const tz = await companyTimeZone(db, ctx.companyId);
  const reasons = rescueReasons(dealRisk(deal, dayIn(tz, new Date()), limits, tz).reasons);
  if (deal.status !== "open" || !reasons.length) return NextResponse.json({ error: "This deal has no warning an email can answer." }, { status: 409 });

  let contactName: string | null = null;
  if (body.contactId) {
    try {
      const c = (await contactsOfDeal(db, pid)).find((x) => x.id === body.contactId);
      if (!c) return NextResponse.json({ error: "That contact isn't on this deal." }, { status: 404 });
      contactName = c.name || null;
    } catch (e) {
      if (!(e instanceof AccountReadError)) throw e;
      console.error(`[rescue-draft] contacts read failed deal=${pid}: ${e.message}`);
      return NextResponse.json({ error: "Couldn't read the deal's contacts — try again." }, { status: 500 });
    }
  }

  const dc = await loadDealCalls(db, pid);
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read the deal's calls — try again." }, { status: 500 });
  const sessionIds = dc.calls.map((c) => c.sessionId).slice(0, 5);
  if (!sessionIds.length) return NextResponse.json({ error: "No call with a transcript on this deal yet — the draft is written from the deal's calls." }, { status: 409 });

  const words = riskWords(limits);
  // One paid draft at a time per asker, deal and contact (sweep 2026-12-25): the draft is never saved, so a second
  // press while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
  const key = dealDraftRunKey(ctx.userId, "rescue", { dealId: pid, contactId: body.contactId ?? null });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "rescue-draft" }, async () => {
    const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds, question: rescueQuestion({ contactName, warnings: reasons.map((x) => words[x]) }), chatId: null, save: false });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    // §2.2: the coach's own verdict, consumed — never re-derived here.
    if (r.suppressed) return NextResponse.json({ draft: null, suppressed: true });
    const text = draftText(r.answer);
    if (!text) return NextResponse.json({ error: "The draft came back empty — try again." }, { status: 502 });
    // No link was asked for: a draft that adds one is not used (the engage draft's rule, with no template links).
    const draft = draftWithLinks(text, "");
    if (!draft) return NextResponse.json({ error: "The draft added a link, so it wasn't used — try again or write it yourself." }, { status: 502 });
    return NextResponse.json({ draft, citations: r.citations, sessionIds, reasons });
  });
}
