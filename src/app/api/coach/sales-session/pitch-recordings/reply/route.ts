import { NextRequest, NextResponse } from "next/server";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { visiblePitchIds } from "@/lib/coach/pitchScore/scoreVisibility";
import { notifyCommentMention } from "@/lib/coach/recordings/notifyRecording";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/sales-session/pitch-recordings/reply { commentId, body } — a reply on a call comment (0467; Gong gap
 * C-CI-28). Anyone who can READ the comment may reply — the rep answering their manager, another manager joining in.
 *
 * WHO MAY REPLY IS THE READ RULE, NOT A COPY OF IT (§2.2). The comment is read through the CALLER's client: its RLS
 * (rss_comment_base_visible, the named/only-me rule, the hidden-call policy) decides, and a comment they can't read is
 * a 404. The write then goes through rss_insert_reply (service role, one transaction), which copies the thread's call,
 * point, sent flag and who-can-read from the parent — so a reply is read by exactly the people who read the thread.
 * A reply to a reply goes on the thread's first comment (one level). The author is stamped from the session.
 * The score's own visibility (0401) and the call's hidden state (0337) are asked of the database again before the
 * write, as the comment writer does; a failed check is a 500, never a write.
 */
// The insert, its checks and the agents run after it (review round 47): a screen whose answer was lost waits this long
// plus a margin before a read that does not show the words frees them again (commentRouteWindow's COMMENT_ROUTE_MAX_S).
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-comment-reply", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let body: { commentId?: unknown; body?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const commentId = typeof body.commentId === "string" ? body.commentId : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!UUID.test(commentId)) return NextResponse.json({ error: "Which comment?" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "A reply needs something in it." }, { status: 400 });
  if (text.length > 2000) return NextResponse.json({ error: "Keep a reply under 2000 characters." }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  const read = async (id: string) =>
    db.from("recording_comments").select("id, pitch_id, session_id, parent_id, author_id, visibility, timestamp_s").eq("id", id).maybeSingle();
  const first = await read(commentId);
  if (first.error) {
    console.error(`[comment-reply] read failed user=${ctx.userId}: ${first.error.message}`);
    return NextResponse.json({ error: "Couldn't check that comment. Try again." }, { status: 500 });
  }
  if (!first.data) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  let root = first.data as { id: string; pitch_id: string | null; session_id: string | null; parent_id: string | null; author_id: string; visibility: string; timestamp_s: number };
  if (root.parent_id) {
    const r = await read(String(root.parent_id));
    if (r.error) return NextResponse.json({ error: "Couldn't check that comment. Try again." }, { status: 500 });
    if (!r.data) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
    root = r.data as typeof root;
  }

  const admin = createAdminClient();
  // The thread's call: its score's when it has one, the call alone when it doesn't (0468).
  let call: { pitchId: string | null; sessionId: string | null; repId: string };
  if (root.pitch_id) {
    const { data: pitch, error: pErr } = await admin.from("pitch_scores").select("id, company_id, rep_id, session_id").eq("id", root.pitch_id).maybeSingle();
    if (pErr) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (!pitch || pitch.company_id !== ctx.companyId) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
    const seeable = await visiblePitchIds(admin, ctx.userId, [String(pitch.id)]).then((v) => v.size > 0, () => null);
    if (seeable === null) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (!seeable) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
    call = { pitchId: String(pitch.id), sessionId: (pitch.session_id as string | null) ?? null, repId: String(pitch.rep_id) };
  } else {
    const { data: sess, error: sErr } = await admin.from("coaching_sessions").select("id, company_id, agent_id").eq("id", String(root.session_id)).maybeSingle();
    if (sErr) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (!sess || sess.company_id !== ctx.companyId) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
    call = { pitchId: null, sessionId: String(sess.id), repId: String(sess.agent_id) };
  }
  if (call.sessionId) {
    const sid = call.sessionId;
    const hid = await hiddenFrom(admin, [sid], ctx.userId).then((h) => h.has(sid), () => null);
    if (hid === null) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
    if (hid) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  }

  // A 'named' thread: the reply is named to the same people, plus whoever started it, minus the one replying — so
  // everyone in the conversation can read the reply. 'everyone' and 'only me' threads need no names.
  let mentions: string[] = [];
  if (root.visibility === "named") {
    const { data: ms, error: mErr } = await admin.from("recording_comment_mentions").select("user_id").eq("company_id", ctx.companyId).eq("comment_id", root.id);
    if (mErr) return NextResponse.json({ error: "Couldn't check who is in this thread. Try again." }, { status: 500 });
    mentions = [...new Set([...((ms ?? []) as Array<{ user_id: string }>).map((m) => String(m.user_id)), String(root.author_id)])].filter((id) => id !== ctx.userId);
  }
  const ins = await admin.rpc("rss_insert_reply", { p_parent: root.id, p_author: ctx.userId, p_body: text, p_mentions: mentions });
  if (ins.error || !ins.data) {
    if (isCallErasedRefusal(ins.error)) return callErasedResponse();
    console.error(`[comment-reply] insert failed comment=${root.id} user=${ctx.userId}: ${ins.error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Could not save the reply." }, { status: 500 });
  }

  // Tell whoever started the thread (best-effort: the reply is saved either way).
  if (String(root.author_id) !== ctx.userId) {
    const { data: me } = await admin.from("profiles").select("full_name").eq("id", ctx.userId).maybeSingle();
    await notifyCommentMention({
      companyId: ctx.companyId,
      recipientId: String(root.author_id),
      repId: call.repId,
      sessionId: call.sessionId,
      payload: { pitch_id: call.pitchId, timestamp_s: Number(root.timestamp_s), excerpt: text.slice(0, 160), author_name: (me as { full_name?: string | null } | null)?.full_name ?? null, reply: true },
    });
  }
  return NextResponse.json({ ok: true, id: String(ins.data), parentId: root.id });
}
