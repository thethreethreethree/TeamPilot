import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { engageDraftRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { draftQuestion, draftText, draftWithLinks } from "@/lib/coach/remote/engage/draft";
import { EngageReadError, listEngage } from "@/lib/coach/remote/engage/today";

/**
 * POST /api/coach/remote/engage/draft { enrolmentId } → { draft, citations, sessionId } | { draft: null, suppressed }
 * Engage E32 (Gong F24.1 manual email, AI follow-up drafts): drafts the enrolment's current email step from the deal's
 * newest call, through Ask Coach as the asker (the call opened with their access; a hidden call stays hidden). The
 * step comes from Today's own replay (listEngage), so the template, contact and state are the ones on screen. Nothing
 * is sent or saved: the draft goes into the step for the rep to read and change (§3.3). Errors are said, never an
 * empty draft: not an email step / no call on the deal → 409; a failed read → 500. The draft holds a claim while it is
 * written (askRunKey.engageDraftRunKey, aiRunClaim): the same step pressed again while it runs is a 409 with
 * `building: true`, and nothing is paid for twice.
 */
export const maxDuration = 60;
const Body = z.object({ enrolmentId: z.string().uuid() });

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-draft", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());

  const { data: enr, error: eErr } = await db.from("engage_enrolments").select("id, prospect_id").eq("id", body.enrolmentId).maybeSingle();
  if (eErr) return NextResponse.json({ error: "Couldn't open that step — try again." }, { status: 500 });
  if (!enr) return NextResponse.json({ error: "Step not found." }, { status: 404 });
  let item;
  try {
    item = (await listEngage(db, { prospectId: String(enr.prospect_id) })).find((i) => i.enrolmentId === body.enrolmentId);
  } catch (e) {
    if (!(e instanceof EngageReadError)) throw e;
    console.error(`[engage-draft] read failed company=${ctx.companyId}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't open that step — try again." }, { status: 500 });
  }
  if (!item) return NextResponse.json({ error: "Step not found." }, { status: 404 });
  if (item.state !== "active" || item.step?.kind !== "email") return NextResponse.json({ error: "Only an email step that's due can be drafted." }, { status: 409 });

  // The deal's newest call, read as the asker: a call they can't open isn't offered.
  // Newest links first, capped: a deal past 200 calls still offers its newest (the 2026-11-28 recommendedContacts lesson).
  const { data: links, error: lErr } = await db.from("remote_prospect_calls").select("session_id").eq("prospect_id", item.prospectId).order("id", { ascending: false }).limit(200);
  if (lErr) return NextResponse.json({ error: "Couldn't read the deal's calls — try again." }, { status: 500 });
  const ids = [...new Set((links ?? []).map((l) => String((l as { session_id: string }).session_id)))].slice(0, 200);
  let newest: string | null = null;
  if (ids.length) {
    const { data: calls, error: cErr } = await db.from("coaching_sessions").select("id, started_at").in("id", ids).order("started_at", { ascending: false }).limit(1);
    if (cErr) return NextResponse.json({ error: "Couldn't read the deal's calls — try again." }, { status: 500 });
    newest = calls?.[0] ? String((calls[0] as { id: string }).id) : null;
  }
  if (!newest) return NextResponse.json({ error: "No call on this deal yet — a draft is written from the deal's last call." }, { status: 409 });

  const question = draftQuestion({ contactName: item.contactName, contactTitle: item.contactTitle, subject: item.step.subject, text: item.step.text });
  const step = item.step;
  const sessionId = newest;
  // One paid draft at a time per asker, step and call (sweep 2026-12-25): the draft is never saved, so a second press
  // while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
  const key = engageDraftRunKey(ctx.userId, { enrolmentId: body.enrolmentId, sessionId });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "engage-draft" }, async () => {
    const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds: [sessionId], question, chatId: null, save: false });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.suppressed) return NextResponse.json({ draft: null, suppressed: true });
    const text = draftText(r.answer);
    if (!text) return NextResponse.json({ error: "The draft came back empty — try again." }, { status: 502 });
    const draft = draftWithLinks(text, step.text);
    if (!draft) return NextResponse.json({ error: "The draft had a link that isn't in the template, so it wasn't used — try again or write it yourself." }, { status: 502 });
    return NextResponse.json({ draft, citations: r.citations, sessionId });
  });
}
