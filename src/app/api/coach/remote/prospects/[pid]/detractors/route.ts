import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { detractorsRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { listProspects } from "@/lib/coach/remote/prospects";
import { AccountReadError, contactsOfDeal } from "@/lib/coach/remote/revenue/accounts";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { DETRACTOR_CALLS, detractorQuestion } from "@/lib/coach/remote/revenue/detractors";

/**
 * POST /api/coach/remote/prospects/:pid/detractors { guess? } → { answer, citations, sessionIds } | { answer: null, suppressed }
 * Gong gap C-DEAL-70 (detractors.ts): the coach reads the deal's newest calls (up to 8 with transcripts) for customer-side
 * people whose words show resistance, and whether each is on the deal's contact list. Through Ask Coach as the asker —
 * calls' RLS, the tree and hidden calls apply. Nothing is saved; no one is labelled on the deal (§3.3).
 * Errors are said, never an empty answer: no calls → 409; a failed read → 500. The read holds a claim while it runs
 * (askRunKey.detractorsRunKey, aiRunClaim): the same deal and guess pressed again while it runs is a 409 with
 * `building: true`, and nothing is paid for twice.
 */
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ guess: z.string().trim().max(200).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "deal-detractors", windowMs: 60_000, max: 10 });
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
  if (!deals.some((d) => d.id === pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });

  let contacts: Array<{ name: string; role: string }>;
  try {
    contacts = (await contactsOfDeal(db, pid)).map((c) => ({ name: c.name, role: c.role })).filter((c) => c.name);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    console.error(`[detractors] contacts read failed deal=${pid}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't read the deal's contacts — try again." }, { status: 500 });
  }

  // Up to DETRACTOR_CALLS calls (review 2026-12-14): the default of DEAL_CALLS (5) made the slice below a no-op.
  const dc = await loadDealCalls(db, pid, { maxCalls: DETRACTOR_CALLS });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read the deal's calls — try again." }, { status: 500 });
  const sessionIds = dc.calls.map((c) => c.sessionId).slice(0, DETRACTOR_CALLS);
  if (!sessionIds.length) return NextResponse.json({ error: "No call with a transcript on this deal yet — detractors are found in what was said." }, { status: 409 });

  // One paid read at a time per asker, deal and guess (sweep 2026-12-25): the read is never saved, so a second press
  // while the first was still running found nothing and paid again. It now gets the 409 busy answer.
  const key = detractorsRunKey(ctx.userId, { dealId: pid, guess: body.guess ?? null });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "detractors" }, async () => {
    const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds, question: detractorQuestion({ contacts, guess: body.guess ?? null }), chatId: null, save: false });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    // §2.2: the coach's own verdict, consumed — never re-derived here.
    if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
    if (!r.answer.trim()) return NextResponse.json({ error: "The read came back empty — try again." }, { status: 502 });
    return NextResponse.json({ answer: r.answer, citations: r.citations, sessionIds });
  });
}
