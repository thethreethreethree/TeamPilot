import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { contactBriefCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { numberedTranscript } from "@/lib/coach/remote/followThrough";
import { callsBlock } from "@/lib/coach/remote/revenue/playbook";
import { loadCallsByIds } from "@/lib/coach/remote/revenue/dealCalls";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { CONTACT_BRIEF_MAX_S, CONTACT_BRIEF_SYSTEM, CONTACT_CALLS, CONTACT_LINES, contactBriefClaimKey, contactBriefMessage, numberRecord, parseContactBrief } from "@/lib/coach/remote/revenue/contactBrief";
import { loadContactRecord } from "@/lib/coach/remote/revenue/dealRecord";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";

// CONTACT_BRIEF_MAX_S in contactBrief.ts; a segment config must be a literal.
export const maxDuration = 90;

/**
 * POST /api/coach/remote/contacts/:cid/brief → { brief, writtenAt } — a brief on one contact from the calls they were on
 * (Gong gap C-AI-02). Written now and NEVER STORED (founder picker 2026-12-12 "Fresh each time"): nothing is saved, so
 * nothing new quotes the customer for erasure to find.
 * The contact, its call links and the calls are all read through the CALLER's client — contacts' RLS, call links', the
 * calls' (tree, hidden calls) and transcripts' — so the brief reads only calls this person can already open.
 * The contact's record (their deals and role, its changes, what was logged with them) is read through the same client
 * (loadContactRecord) and given beside the calls as its own labeled source; one the caller can't open is left out and
 * the answer says so (`recordIncluded: false`). A failed record read stops before any AI call. The run holds a claim
 * (sweep 2026-12-25): a second press while the first is still being written is a 409 `building`, never paid twice.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const limited = rateLimit(req, { id: "remote-contact-brief", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { cid } = await params;
  if (!UUID.test(cid)) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());

  const { data: contact, error: cErr } = await db.from("contacts_current").select("id, name, title").eq("id", cid).maybeSingle();
  if (cErr) return NextResponse.json({ error: "Couldn't read this contact." }, { status: 500 });
  if (!contact) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  const { data: links, error: lErr } = await db.from("call_contacts_current").select("session_id").eq("contact_id", cid).eq("linked", true).order("created_at", { ascending: false }).order("session_id", { ascending: false }).limit(500);
  if (lErr) return NextResponse.json({ error: "Couldn't read this contact's calls." }, { status: 500 });
  const ids = [...new Set(((links ?? []) as Array<{ session_id: string }>).map((l) => String(l.session_id)))];
  if (!ids.length) return NextResponse.json({ error: "Link this contact to a call first — the brief is read from their calls." }, { status: 409 });

  // Newest phone/video sales calls they're on, chosen before loading lines; ids go 150 a request (the URL limit).
  type S = { id: string; started_at: string; context: string | null; session_kind: string | null };
  const sessions: S[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db.from("coaching_sessions").select("id, started_at, context, session_kind").in("id", ids.slice(i, i + 150));
    if (error) return NextResponse.json({ error: "Couldn't read this contact's calls." }, { status: 500 });
    sessions.push(...((data ?? []) as S[]));
  }
  const newest = sessions
    .filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales"))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, CONTACT_CALLS)
    .map((s) => s.id);
  const calls = await loadCallsByIds(db, newest, { maxCalls: CONTACT_CALLS, maxLines: CONTACT_LINES });
  if (calls === "failed") return NextResponse.json({ error: "Couldn't read this contact's calls." }, { status: 500 });
  if (!calls.length) return NextResponse.json({ error: "This contact's calls have no transcripts yet." }, { status: 409 });

  const rec = await loadContactRecord(db, cid);
  if (rec === "failed") return NextResponse.json({ error: "Couldn't read this contact's record, so no brief was written. Try again." }, { status: 500 });
  const numbered = rec === "hidden" ? null : numberRecord(rec.text);

  return withAiRunClaim({ key: contactBriefClaimKey(ctx.userId, cid), companyId: ctx.companyId, maxDurationSeconds: CONTACT_BRIEF_MAX_S, label: "contact-brief" }, async () => {
    // A model call that throws is said in a sentence (review round 47): Next answered an empty 500, which the screen
    // must read as "may still be running" and held Write a brief for about a minute and three quarters. The run has
    // ended here (the claim is given back), so the sentence frees it. 502 or 429, never the provider's own status: its
    // 401 would read as the person being signed out.
    let ai: Awaited<ReturnType<typeof contactBriefCoach>>;
    try {
      ai = await contactBriefCoach({
        companyId: ctx.companyId,
        systemPrompt: CONTACT_BRIEF_SYSTEM + CONVERSATION_IS_DATA,
        userMessage: contactBriefMessage(contact as { name: string | null; title: string | null }, callsBlock(calls, numberedTranscript), numbered ? numbered.block : null),
        sessionId: calls[0]!.sessionId,
      });
    } catch (err) {
      if (err instanceof LlmError) return NextResponse.json({ error: llmPublicMessage(err), kind: err.kind }, { status: err.kind === "rate_limit" ? 429 : 502 });
      console.error("[contact-brief] run failed:", err);
      return NextResponse.json({ error: "Couldn't write the brief, and nothing was kept. Try again." }, { status: 500 });
    }
    if (ai.suppressed) return NextResponse.json({ error: "The coach isn't answering right now." }, { status: 409 });
    const brief = ai.text.trim() ? parseContactBrief(ai.text, calls, numbered?.lines ?? []) : null;
    if (!brief) return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
    return NextResponse.json({ brief, writtenAt: new Date().toISOString(), calls: calls.length, recordIncluded: numbered !== null });
  });
}
