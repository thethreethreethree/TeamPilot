import { NextRequest, NextResponse, after } from "next/server";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { tagsIn } from "@/lib/coach/remote/commentTags";
import { runAgentsForCommentTagged } from "@/lib/coach/remote/engage/agents";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { notifyCommentMention, notifyRecordingEvent } from "@/lib/coach/recordings/notifyRecording";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { visiblePitchIds } from "@/lib/coach/pitchScore/scoreVisibility";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readCallComments } from "@/lib/coach/recordings/readRecordings";
import { keyMoments } from "@/lib/coach/recordings/keyMoments";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/sales-session/pitch-recordings/comment — guide Step 4, item 6.
 *
 *     "Save and send to rep" notifies the rep and shows the comment in their Pitch detail.
 *
 * Two buttons, ONE row, and `sent_to_rep` is the difference. A draft the manager keeps and a
 * comment the rep has read are different facts (0259's header), so the flag is set at insert and
 * never updated — a correction is a new comment.
 *
 * SERVER-SIDE AUTHORSHIP. `recording_comments` has no insert policy at all; this route is the only
 * writer, and it stamps `author_id` from the session rather than the body. A client-supplied
 * author is a manager's name on somebody else's words.
 *
 * THE COMPANY CHECK IS NOT OPTIONAL HERE. The insert runs with the service role, which is exactly
 * the case where RLS is not carrying the rule — so the pitch is read first and its `company_id`
 * must match the manager's. Skipping it would let a manager comment on any pitch id in the
 * database, which the policy would have prevented and the admin client will not.
 */
// The insert, its checks and the agents run after it (review round 47): a screen whose answer was lost waits this long
// plus a margin before a read that does not show the words frees them again (commentRouteWindow's COMMENT_ROUTE_MAX_S).
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET ?sessionId=… — the comments on one call, for the call page (C-CI-28, 0468). Everything is read through the
 * CALLER's client: the call (coaching_sessions' RLS, the hidden-call policy) and the score (pitch_scores' RLS, which
 * carries 0401's scorecard visibility) decide whether they may open it, and recording_comments' RLS decides which
 * comments they read — a rep only what was sent to them, a 'named' comment only its people. Nothing here re-derives
 * those rules (§2.2). Answers which key a new comment takes: the score when the caller can see one, else the call.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-pitch-recording-comment-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sessionId = req.nextUrl.searchParams.get("sessionId") ?? "";
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Which call?" }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  const [callRes, pitchRes] = await Promise.all([
    db.from("coaching_sessions").select("id, agent_id").eq("id", sessionId).maybeSingle(),
    db.from("pitch_scores").select("id").eq("session_id", sessionId).order("recorded_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (callRes.error || pitchRes.error) {
    console.error(`[recording-comment] call read failed call=${sessionId}: ${(callRes.error ?? pitchRes.error)!.message}`);
    return NextResponse.json({ error: "Couldn't load the comments. Try again." }, { status: 500 });
  }
  if (!callRes.data) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const pitchId = pitchRes.data ? String(pitchRes.data.id) : null;
  try {
    const comments = await readCallComments(db, { pitchId, sessionId });
    return NextResponse.json({
      moments: keyMoments({ elements: [], events: [], comments }),
      viewerId: ctx.userId,
      pitchId,
      repId: String(callRes.data.agent_id),
    });
  } catch (e) {
    console.error(`[recording-comment] ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the comments. Try again." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-pitch-recording-comment", windowMs: 60_000, max: 30 });
  if (limited) return limited;

  const manager = await salesCoachManagerOrRefusal(req);
  if (manager instanceof NextResponse) return manager;

  let body: { pitchId?: unknown; sessionId?: unknown; timestampS?: unknown; body?: unknown; sendToRep?: unknown; visibility?: unknown; mentions?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  let pitchId = typeof body.pitchId === "string" ? body.pitchId : "";
  // C-CI-28 (0468): the call page may send the CALL instead — a call with no score yet still takes comments.
  const callId = typeof body.sessionId === "string" && UUID.test(body.sessionId) ? body.sessionId : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const at = Number(body.timestampS);
  const sendToRep = body.sendToRep === true;
  // RSS F9.8 (0293): who may read it, and who is @mentioned. Default 'everyone' = the behaviour before 0293.
  const visibility = body.visibility === "named" || body.visibility === "only_me" ? body.visibility : "everyone";
  const mentions = Array.isArray(body.mentions)
    ? [...new Set(body.mentions.filter((x): x is string => typeof x === "string"))].filter((id) => id !== manager.userId)
    : [];
  if (mentions.length > 20) return NextResponse.json({ error: "Mention at most 20 people." }, { status: 400 });
  if (visibility === "named" && mentions.length === 0) {
    return NextResponse.json({ error: "Name at least one person, or choose Everyone or Only me." }, { status: 400 });
  }
  if (visibility === "only_me" && mentions.length > 0) {
    return NextResponse.json({ error: "A note for only you can't mention anyone." }, { status: 400 });
  }
  // "Sent to the rep" must mean the rep can read it: sent_to_rep feeds "feedback given" (feedback.ts), and a sent
  // comment the rep cannot see would be counted as feedback nobody received.
  if (sendToRep && visibility === "only_me") {
    return NextResponse.json({ error: "A note for only you can't also be sent to the rep." }, { status: 400 });
  }

  if (!pitchId && !callId) return NextResponse.json({ error: "Which recording?" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "A comment needs something in it." }, { status: 400 });
  if (text.length > 2000) {
    return NextResponse.json({ error: "Keep a comment under 2000 characters." }, { status: 400 });
  }
  if (!Number.isFinite(at) || at < 0) {
    // The table's CHECK says the same thing. Saying it here too means the manager gets a sentence
    // instead of a 500, and the CHECK stays as the thing that makes it true.
    return NextResponse.json({ error: "A comment needs a point in the recording." }, { status: 400 });
  }

  const admin = createAdminClient();
  // A scored call's comment stays on its score, where the Pitch detail and Coach Assessment read it; only a call with no
  // score is commented on by the call alone (0468). Asked here, not trusted from the page: it may have been scored since.
  if (!pitchId) {
    const { data: sp, error: spErr } = await admin
      .from("pitch_scores")
      .select("id")
      .eq("company_id", manager.companyId)
      .eq("session_id", callId)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (spErr) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (sp) pitchId = String(sp.id);
  }
  let target: { pitchId: string | null; sessionId: string | null; repId: string };
  if (pitchId) {
    const pitchCheck = await checkPitch(req, admin, manager, pitchId);
    if (pitchCheck instanceof NextResponse) return pitchCheck;
    target = pitchCheck;
  } else {
    const { data: call, error: cErr } = await admin.from("coaching_sessions").select("id, company_id, agent_id").eq("id", callId).maybeSingle();
    if (cErr) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (!call || call.company_id !== manager.companyId) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    // The same two questions as a scored call: the reporting tree (the call's owner) and the call's hidden state.
    // A failed tree check is not "not on your team" (review 2026-12-14): the checked form, and a 503 to retry.
    const callInTree = await treeAllowsRepChecked(req, String(call.agent_id));
    if (callInTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
    if (!callInTree) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    const hid = await hiddenFrom(admin, [callId], manager.userId).then((h) => h.has(callId), () => null);
    if (hid === null) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (hid) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    target = { pitchId: null, sessionId: callId, repId: String(call.agent_id) };
  }

  if (sendToRep && visibility === "named" && !mentions.includes(target.repId)) {
    return NextResponse.json({ error: "To send it to the rep, name the rep too, or choose Everyone." }, { status: 400 });
  }
  // Everyone mentioned must be able to read this comment under the SAME rule the database uses
  // (rss_comment_base_visible, 0293). Refused with names rather than mentioned-but-unseen.
  const mentioned: Array<{ id: string; name: string | null }> = [];
  if (mentions.length) {
    const { data: people, error: peopleErr } = await admin
      .from("profiles")
      .select("id, full_name")
      .eq("company_id", manager.companyId)
      .in("id", mentions);
    // A failed read is not an empty or foreign result (review 2026-12-14): it answered as not on your team or no one.
    if (peopleErr) throw new Error(`[coach/sales-session/pitch-recordings/comment] profiles read failed: ${peopleErr.message}`);
    const byId = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
    const cannot: string[] = [];
    for (const id of mentions) {
      if (!byId.has(id)) {
        cannot.push("someone not on your team");
        continue;
      }
      // The read rule for this comment's key: the score's (0293) or, with no score, the call's (0468) — one rule each.
      const { data: ok, error: vErr } = target.pitchId
        ? await admin.rpc("rss_comment_base_visible", { viewer: id, p_pitch: target.pitchId, p_sent: sendToRep })
        : await admin.rpc("rss_comment_call_visible", { viewer: id, p_session: target.sessionId, p_sent: sendToRep });
      if (vErr) {
        console.error(`[recording-comment] mention check failed pitch=${target.pitchId} call=${target.sessionId}: ${vErr.message}`);
        return NextResponse.json({ error: "Mentions couldn't be checked. Try again." }, { status: 503 });
      }
      if (ok === true) mentioned.push({ id, name: byId.get(id) ?? null });
      else cannot.push(byId.get(id) ?? "a teammate");
    }
    if (cannot.length) {
      return NextResponse.json(
        { error: `${cannot.join(", ")} can't see this call${sendToRep ? "" : " (or it isn't sent to the rep)"}, so they can't be mentioned.` },
        { status: 400 },
      );
    }
  }

  // With a visibility choice or mentions, the comment and its mentions are written in ONE transaction
  // (rss_insert_comment, 0296): a 'named' comment without its mention rows would read as sent while nobody but the
  // author could open it. A plain comment keeps the original single insert (works before 0293/0296 are applied).
  let inserted: { id: string; timestamp_s: number; body: string; sent_to_rep: boolean; created_at: string } | null = null;
  let error: { message: string } | null = null;
  if (!target.pitchId) {
    // A call with no score (0468): always the one-transaction writer, which keys the row to the call alone.
    const r = await admin.rpc("rss_insert_call_comment", {
      p_company: manager.companyId,
      p_session: target.sessionId,
      p_author: manager.userId,
      p_timestamp_s: Math.round(at),
      p_body: text,
      p_sent: sendToRep,
      p_visibility: visibility,
      p_mentions: mentioned.map((m) => m.id),
    });
    if (r.error) error = r.error;
    else inserted = { id: String(r.data), timestamp_s: Math.round(at), body: text, sent_to_rep: sendToRep, created_at: new Date().toISOString() };
  } else if (visibility !== "everyone" || mentioned.length) {
    const r = await admin.rpc("rss_insert_comment", {
      p_company: manager.companyId,
      p_pitch: pitchId,
      p_author: manager.userId,
      p_timestamp_s: Math.round(at),
      p_body: text,
      p_sent: sendToRep,
      p_visibility: visibility,
      p_mentions: mentioned.map((m) => m.id),
    });
    if (r.error) error = r.error;
    else inserted = { id: String(r.data), timestamp_s: Math.round(at), body: text, sent_to_rep: sendToRep, created_at: new Date().toISOString() };
  } else {
    const r = await admin
      .from("recording_comments")
      .insert({
        company_id: manager.companyId,
        pitch_id: pitchId,
        author_id: manager.userId,
        timestamp_s: Math.round(at),
        body: text,
        sent_to_rep: sendToRep,
      })
      .select("id, timestamp_s, body, sent_to_rep, created_at")
      .maybeSingle();
    error = r.error;
    inserted = r.data;
  }

  if (error || !inserted) {
    // A call erased at a customer's request takes no more comments: the one true sentence (supervisor round 71).
    if (isCallErasedRefusal(error)) return callErasedResponse();
    // Never the database's words. The message can carry a column name, a constraint name or a row
    // fragment, and this response goes to a browser (CWE-209).
    console.error(
      `[recording-comment] insert failed pitch=${target.pitchId} call=${target.sessionId} manager=${manager.userId}: ${error?.message ?? "no row"}`
    );
    return NextResponse.json({ error: "Could not save the comment." }, { status: 500 });
  }

  // Item 6's other half. Best-effort: the comment is saved either way, and a rep who is not
  // notified still sees it on their Pitch detail — a degradation, not a lost comment.
  let notified = false;
  if (sendToRep) {
    notified = await notifyRecordingEvent({
      companyId: manager.companyId,
      repId: target.repId,
      sessionId: target.sessionId,
      type: "recording_comment",
      payload: { pitch_id: target.pitchId, timestamp_s: Math.round(at), excerpt: text.slice(0, 160) },
    });
  }

  // Mentions are already saved with the comment (one transaction). Telling them is best-effort per person.
  let mentionedCount = 0;
  if (mentioned.length) {
    {
      const { data: me } = await admin.from("profiles").select("full_name").eq("id", manager.userId).maybeSingle();
      for (const m of mentioned) {
        const ok = await notifyCommentMention({
          companyId: manager.companyId,
          recipientId: m.id,
          repId: target.repId,
          sessionId: target.sessionId,
          payload: { pitch_id: target.pitchId, timestamp_s: Math.round(at), excerpt: text.slice(0, 160), author_name: (me?.full_name as string | null) ?? null },
        });
        if (ok) mentionedCount += 1;
      }
    }
  }

  // 0505 (C-CI-85): a #tag in a comment everyone on the call can read runs the agents watching that tag, when the call is
  // on a deal. A private note (only me, or named people) never acts: an agent may tell the rep or post to a webhook.
  const tags = visibility === "everyone" && target.sessionId ? tagsIn(text) : [];
  if (tags.length && target.sessionId) {
    const sessionId = target.sessionId;
    after(() => runAgentsForCommentTagged(createAdminClient(), { companyId: manager.companyId, sessionId, commentId: String(inserted.id), tags }));
  }

  return NextResponse.json({ comment: { ...inserted, visibility }, notified, mentioned: mentionedCount });
}


type Manager = { userId: string; companyId: string };

/** A scored call: the score must be this company's, in the manager's tree, visible to them (0401) and not hidden (0337). */
async function checkPitch(
  req: NextRequest,
  admin: ReturnType<typeof createAdminClient>,
  manager: Manager,
  pitchId: string,
): Promise<NextResponse | { pitchId: string; sessionId: string | null; repId: string }> {
  const { data: pitch, error: pitchErr } = await admin
    .from("pitch_scores")
    .select("id, company_id, rep_id, session_id")
    .eq("id", pitchId)
    .maybeSingle();
  // A failed read is not "Recording not found" (review 2026-12-14).
  if (pitchErr) {
    console.error("[pitch-recordings] pitch read failed:", pitchErr.message);
    return NextResponse.json({ error: "Couldn't load that recording right now. Try again." }, { status: 500 });
  }

  if (!pitch || pitch.company_id !== manager.companyId) {
    return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  }
  // Reporting tree (RSS Phase 0 step 8): service-role route, so it asks the RLS question explicitly.
  // A failed tree check is not "not on your team" (review 2026-12-14): the checked form, and a 503 to retry.
  const inTree = await treeAllowsRepChecked(req, String(pitch.rep_id));
  if (inTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  if (!inTree) {
    return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  }
  // 0401 (Gong F15.12): a score this manager may not see (its scorecard set to admins only) can't be commented on or
  // shared by them. The database's verdict; a failed check is a 500.
  const seeable = await visiblePitchIds(admin, manager.userId, [String(pitch.id)]).then((v) => v.size > 0, () => null);
  if (seeable === null) return NextResponse.json({ error: "Couldn't check this recording. Try again." }, { status: 500 });
  if (!seeable) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  // 0337: a call a company phrase hid from this manager can't be commented on, shared or corrected — they can't open
  // it. The database's verdict (hiddenFrom); a failed check is a 500, never a write to a call it couldn't clear.
  if (pitch.session_id) {
    const sid = String(pitch.session_id);
    const hid = await hiddenFrom(admin, [sid], manager.userId).then((h) => h.has(sid), () => null);
    if (hid === null) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (hid) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  }

  return { pitchId: String(pitch.id), sessionId: (pitch.session_id as string | null) ?? null, repId: String(pitch.rep_id) };
}

/**
 * PATCH — the AUTHOR edits or removes their own comment (0333; Gong F9.8 "edit/delete"). { commentId, body } edits;
 * { commentId, remove: true } removes. Nothing is overwritten: a revision row is appended and readers show the latest
 * (applyCommentRevisions). Only the comment's author, in the same company, and only while the comment still shows (an
 * edit after a removal would bring back a comment its author took down).
 *
 * A rep (anyone who isn't a manager) may change only a REPLY they wrote (0467) — a rep writes no comments, only
 * replies — and only one they can still read: that is asked through their own client, so the comment's RLS decides.
 */
export async function PATCH(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-pitch-recording-comment", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const isManager = await requireSalesCoachManager(req);
  const ctx = isManager ?? (await resolveApiAuth(req));
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const manager = { userId: ctx.userId, companyId: ctx.companyId };

  let body: { commentId?: unknown; body?: unknown; remove?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const commentId = typeof body.commentId === "string" ? body.commentId : "";
  const remove = body.remove === true;
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!commentId) return NextResponse.json({ error: "Which comment?" }, { status: 400 });
  if (!remove && !text) return NextResponse.json({ error: "A comment needs something in it." }, { status: 400 });
  if (text.length > 2000) return NextResponse.json({ error: "Keep a comment under 2000 characters." }, { status: 400 });

  const admin = createAdminClient();
  const { data: c, error: cErr } = await admin
    .from("recording_comments")
    .select("id, company_id, author_id, body, parent_id")
    .eq("id", commentId)
    .eq("company_id", manager.companyId)
    .maybeSingle();
  if (cErr) {
    console.error(`[recording-comment] edit read failed comment=${commentId}: ${cErr.message}`);
    return NextResponse.json({ error: "Could not save the change." }, { status: 500 });
  }
  if (!c) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  if (String(c.author_id) !== manager.userId) return NextResponse.json({ error: "Only the person who wrote a comment can change it." }, { status: 403 });
  if (!isManager) {
    if (!c.parent_id) return NextResponse.json({ error: "Only the person who wrote a comment can change it." }, { status: 403 });
    const db = callerScopedDb(req) ?? (await createClient());
    const { data: seen, error: sErr } = await db.from("recording_comments").select("id").eq("id", commentId).maybeSingle();
    if (sErr) return NextResponse.json({ error: "Could not save the change." }, { status: 500 });
    if (!seen) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  }

  const { data: last, error: lErr } = await admin
    .from("recording_comment_revisions")
    .select("body, removed")
    .eq("comment_id", commentId)
    .eq("company_id", manager.companyId)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lErr) {
    console.error(`[recording-comment] revision read failed comment=${commentId}: ${lErr.message}`);
    return NextResponse.json({ error: "Could not save the change." }, { status: 500 });
  }
  if (last?.removed) return NextResponse.json({ error: "That comment was removed." }, { status: 409 });
  const current = (last?.body as string | null) ?? String(c.body);
  if (!remove && text === current) return NextResponse.json({ ok: true, changed: false });

  const { error } = await admin.from("recording_comment_revisions").insert({
    company_id: manager.companyId,
    comment_id: commentId,
    author_id: manager.userId,
    body: remove ? null : text,
    removed: remove,
  });
  if (error) {
    console.error(`[recording-comment] revision insert failed comment=${commentId}: ${error.message}`);
    return NextResponse.json({ error: "Could not save the change." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, changed: true, removed: remove });
}
