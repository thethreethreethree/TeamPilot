import { NextRequest, NextResponse } from "next/server";
import { callErasedResponse, callIsErased } from "@/lib/coach/erasedRefusal";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { loadTrackerHits, runBriefTemplate, withTrackerAnswers } from "@/lib/coach/remote/briefTemplatesRun";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { sectionTrackers, type Answer, type Section } from "@/lib/coach/remote/briefTemplates";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { customBriefRunKey } from "@/lib/coach/remote/macroRunKeys";

export const maxDuration = 60;

/**
 * /api/coach/remote/:id/custom-brief — a brief template run on this call (2026-11-26, Gong F13.2; migration 0364).
 *   GET  ?templateId= → { answers | null } — the stored run on the call's newest transcript, if any.
 *   POST { templateId } → runs it now (once per transcript version; a stored run is returned as is).
 * The call is opened through the CALLER's client first (coaching_sessions RLS: the rep, a manager the tree allows,
 * hidden calls refused), so a person can only brief a call they could open. The stored answers are read the same way
 * (custom_briefs' RLS). The run writes with the service role after that check; the template must be the company's and
 * live. Each answer cites the lines it rests on, or says the call didn't discuss it (briefTemplates.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-custom-brief", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const templateId = new URL(req.url).searchParams.get("templateId") ?? "";
  if (!UUID.test(id) || !UUID.test(templateId)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  // Only a run on the call's CURRENT transcript (review 2026-11-26): after a trim, a correction or a relabel, an older
  // run may quote words that are no longer in the call — it is not shown, and the call can be briefed again.
  const loaded = await loadLines(db, id, audioBaseIso(session.startedAt, session.audioStartedAt) ?? session.startedAt);
  // null is a failed read, not "never run" (review 2026-12-21): it offered Run again for a brief that may be stored.
  if (!loaded) return NextResponse.json({ error: "Couldn't read this call's transcript — try again." }, { status: 500 });
  const { data, error } = await db
    .from("custom_briefs")
    .select("answers, transcript_version, created_at")
    .eq("session_id", id)
    .eq("template_id", templateId)
    .eq("transcript_version", loaded.version)
    .maybeSingle();
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ available: false });
    console.error(`[custom-brief] read failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read that brief." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ available: true, brief: null });
  // Tracker sections are read fresh here too (cross-exam round 81), as a run answers them (C-AI-03): a stored "wasn't
  // heard" from before a tracker read the call, or before unread calls were told apart, is never shown as it was stored.
  // The template's questions by the caller's company; its trackers' hits and reads through the caller's own client.
  let answers = data.answers as Answer[];
  const { data: t, error: tErr } = await createAdminClient().from("brief_templates").select("sections").eq("company_id", ctx.companyId).eq("id", templateId).maybeSingle();
  if (tErr) {
    console.error(`[custom-brief] template read failed session=${id}: ${tErr.message}`);
    return NextResponse.json({ error: "Couldn't read that brief." }, { status: 500 });
  }
  const sections = (t?.sections ?? null) as Section[] | null;
  if (sections && sectionTrackers(sections).length) {
    const hits = await loadTrackerHits(db, id, loaded.version, sectionTrackers(sections));
    if (!hits) return NextResponse.json({ error: "Couldn't read that brief." }, { status: 500 });
    answers = withTrackerAnswers(answers, sections, hits, loaded.lines);
  }
  return NextResponse.json({
    available: true,
    brief: { answers, transcriptVersion: Number(data.transcript_version), createdAt: String(data.created_at) },
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-custom-brief-run", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  let b: { templateId?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const templateId = typeof b.templateId === "string" ? b.templateId : "";
  if (!UUID.test(id) || !UUID.test(templateId)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  if (!isRemoteContext(session.context) || !isSalesCall(session.sessionKind ?? "sales")) return NextResponse.json({ error: "Brief templates run on phone and video sales calls." }, { status: 400 });
  const admin = createAdminClient();
  const { data: t, error: tErr } = await admin.from("brief_templates").select("id, sections, retired_at").eq("company_id", ctx.companyId).eq("id", templateId).maybeSingle();
  if (tErr) {
    if (MISSING.has(String(tErr.code))) return NextResponse.json({ error: "Brief templates are not available on this account yet." }, { status: 503 });
    console.error(`[custom-brief] template read failed: ${tErr.message}`);
    return NextResponse.json({ error: "Couldn't run that brief." }, { status: 500 });
  }
  if (!t || t.retired_at) return NextResponse.json({ error: "Template not found." }, { status: 404 });
  // One run of a template on a call at a time, whoever presses it (review round 49): the answers are stored once for the
  // call, template and transcript version and shown to everyone who can open the call, so a second press while the first
  // was still answering paid for the same brief again. runBriefTemplate answers a stored run without paying, inside the hold.
  return withAiRunClaim({ key: customBriefRunKey(session.id, String(t.id)), companyId: session.companyId, maxDurationSeconds: maxDuration, label: "custom-brief" }, async () => {
    const r = await runBriefTemplate(admin, {
      companyId: ctx.companyId,
      userId: ctx.userId,
      session: { id: session.id, companyId: session.companyId, agentId: session.agentId, startedAt: session.startedAt, audioStartedAt: session.audioStartedAt },
      template: { id: String(t.id), sections: t.sections as Section[] },
    });
    if ((r === "empty" || !r) && (await callIsErased(admin, id))) return callErasedResponse();
    if (r === "empty") return NextResponse.json({ error: "This call has no transcript to brief yet." }, { status: 409 });
    if (r === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
    if (!r) return NextResponse.json({ error: "Couldn't run that brief — try again." }, { status: 502 });
    return NextResponse.json({ brief: r });
  });
}
