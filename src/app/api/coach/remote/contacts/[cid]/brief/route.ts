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
import { CONTACT_BRIEF_SYSTEM, CONTACT_CALLS, CONTACT_LINES, contactBriefMessage, parseContactBrief } from "@/lib/coach/remote/revenue/contactBrief";

export const maxDuration = 90;

/**
 * POST /api/coach/remote/contacts/:cid/brief → { brief, writtenAt } — a brief on one contact from the calls they were on
 * (Gong gap C-AI-02). Written now and NEVER STORED (founder picker 2026-12-12 "Fresh each time"): nothing is saved, so
 * nothing new quotes the customer for erasure to find.
 * The contact, its call links and the calls are all read through the CALLER's client — contacts' RLS, call links', the
 * calls' (tree, hidden calls) and transcripts' — so the brief reads only calls this person can already open.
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

  const ai = await contactBriefCoach({
    companyId: ctx.companyId,
    systemPrompt: CONTACT_BRIEF_SYSTEM + CONVERSATION_IS_DATA,
    userMessage: contactBriefMessage(contact as { name: string | null; title: string | null }, callsBlock(calls, numberedTranscript)),
    sessionId: calls[0]!.sessionId,
  });
  if (ai.suppressed) return NextResponse.json({ error: "The coach isn't answering right now." }, { status: 409 });
  const brief = ai.text.trim() ? parseContactBrief(ai.text, calls) : null;
  if (!brief) return NextResponse.json({ error: "The brief didn't come back usable — try again." }, { status: 502 });
  return NextResponse.json({ brief, writtenAt: new Date().toISOString(), calls: calls.length });
}
