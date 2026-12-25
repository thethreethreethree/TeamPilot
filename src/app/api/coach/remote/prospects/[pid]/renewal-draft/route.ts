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
import { draftText } from "@/lib/coach/remote/engage/draft";
import { listProspects } from "@/lib/coach/remote/prospects";
import { AccountReadError, contactsOfDeal } from "@/lib/coach/remote/revenue/accounts";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { renewalQuestion } from "@/lib/coach/remote/revenue/renewals";

/**
 * POST /api/coach/remote/prospects/:pid/renewal-draft { contactId? } → { draft, citations, sessionIds } | { draft: null, suppressed }
 * Gong gap C-ACCT-08: the AI-drafted renewal email. Written from the deal's newest calls (up to 5, with transcripts),
 * through Ask Coach as the asker — calls' RLS, the tree and hidden calls apply, so the draft only uses what this person
 * may hear. Nothing is sent or saved: the draft is shown on the deal for the rep to read, change and send themselves
 * (§3.3). Only a renewal deal (0476 deal type) is drafted for; the contact, when given, must be on the deal.
 * Errors are said, never an empty draft: not a renewal / no calls → 409; a failed read → 500.
 * The draft holds a claim while it is written (askRunKey.dealDraftRunKey, aiRunClaim): the same deal and contact
 * pressed again while it runs is a 409 with `building: true`, and nothing is paid for twice.
 */
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ contactId: z.string().regex(UUID).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "renewal-draft", windowMs: 60_000, max: 10 });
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
  if (deal.dealType !== "renewal" || deal.status !== "open") return NextResponse.json({ error: "Set this open deal's type to Renewal to draft a renewal email." }, { status: 409 });

  let contactName: string | null = null;
  if (body.contactId) {
    try {
      const c = (await contactsOfDeal(db, pid)).find((x) => x.id === body.contactId);
      if (!c) return NextResponse.json({ error: "That contact isn't on this deal." }, { status: 404 });
      contactName = c.name || null;
    } catch (e) {
      if (!(e instanceof AccountReadError)) throw e;
      console.error(`[renewal-draft] contacts read failed deal=${pid}: ${e.message}`);
      return NextResponse.json({ error: "Couldn't read the deal's contacts — try again." }, { status: 500 });
    }
  }

  const dc = await loadDealCalls(db, pid);
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read the deal's calls — try again." }, { status: 500 });
  const sessionIds = dc.calls.map((c) => c.sessionId).slice(0, 5);
  if (!sessionIds.length) return NextResponse.json({ error: "No call with a transcript on this deal yet — the draft is written from the deal's calls." }, { status: 409 });

  // One paid draft at a time per asker, deal and contact (sweep 2026-12-25): the draft is never saved, so a second
  // press while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
  const key = dealDraftRunKey(ctx.userId, "renewal", { dealId: pid, contactId: body.contactId ?? null });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "renewal-draft" }, async () => {
    const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds, question: renewalQuestion({ contactName, closeDate: deal.closeDate }), chatId: null, save: false });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    // §2.2: the coach's own verdict, consumed — never re-derived here.
    if (r.suppressed) return NextResponse.json({ draft: null, suppressed: true });
    const draft = draftText(r.answer);
    if (!draft) return NextResponse.json({ error: "The draft came back empty — try again." }, { status: 502 });
    return NextResponse.json({ draft, citations: r.citations, sessionIds });
  });
}
