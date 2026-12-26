import { NextRequest, NextResponse } from "next/server";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { createAdminClient } from "@/lib/supabase/admin";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { notifyRecordingEvent } from "@/lib/coach/recordings/notifyRecording";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { visiblePitchIds } from "@/lib/coach/pitchScore/scoreVisibility";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { shareState, type ShareEvent } from "@/lib/coach/recordings/shareState";

/**
 * POST /api/coach/sales-session/pitch-recordings/share — guide Step 4, item 7.
 *
 *     "Save as team example" needs the rep's permission before other reps can hear it.
 *
 * TWO CALLERS, TWO PATHS, AND THEY ARE NOT THE SAME ROUTE WEARING A PARAMETER. A manager may only
 * ASK, and a rep may only ANSWER. The split is in the database (0260's two policies) and it is
 * mirrored here rather than replaced by a role check, because a route is one deploy away from
 * being the only thing between a manager and a recording of somebody else.
 *
 * The ask is written with the service role — `requested` has no insert policy, for the same
 * reason `recording_comments` has none: a client-authored request would forge the asking half
 * too. The answer is written through the CALLER'S client, so 0260's `actor_id = auth.uid() and
 * p.rep_id = auth.uid()` policy is what makes the rep's yes actually the rep's.
 *
 * Nothing here decides whether the clip may play. That verdict is `shareState()` replaying the
 * log, consumed by the GET route and the surface (§2.2).
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-pitch-recording-share", windowMs: 60_000, max: 30 });
  if (limited) return limited;

  const ctx = await resolveApiAuth(req);
  // The 401 sentence every manager route gives a signed-out caller (review round 49).
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  let body: { pitchId?: unknown; kind?: unknown; note?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const pitchId = typeof body.pitchId === "string" ? body.pitchId : "";
  const kind = typeof body.kind === "string" ? body.kind : "";
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;

  if (!pitchId) return NextResponse.json({ error: "Which recording?" }, { status: 400 });

  // ── The rep answering ──────────────────────────────────────────────────────────────────────
  if (kind === "granted" || kind === "declined" || kind === "revoked") {
    const supabase = callerScopedDb(req) ?? (await createClient());
    const { error } = await supabase.from("recording_share_events").insert({
      company_id: ctx.companyId,
      pitch_id: pitchId,
      actor_id: ctx.userId,
      kind,
      note,
    });
    if (error) {
      // The policy is what rejected it — the caller is not the rep whose pitch this is. Logged
      // with its detail, answered without it (CWE-209).
      console.error(
        `[recording-share] answer rejected pitch=${pitchId} actor=${ctx.userId} kind=${kind}: ${error.message}`
      );
      return NextResponse.json({ error: "That is not yours to answer." }, { status: 403 });
    }
    return NextResponse.json({ ok: true, kind });
  }

  // ── The manager asking ─────────────────────────────────────────────────────────────────────
  if (kind !== "requested") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const manager = await salesCoachManagerOrRefusal(req);
  if (manager instanceof NextResponse) return manager;

  const admin = createAdminClient();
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

  // Service-role insert, so the company check is carried here rather than by a policy.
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
  if (String(pitch.rep_id) === manager.userId) {
    // A manager's own pitch needs no permission from anyone else, and a self-addressed request
    // would sit unanswered in their own bell forever.
    return NextResponse.json({ error: "This is your own recording." }, { status: 400 });
  }

  // A request the rep has not answered yet is not asked again (sweep 2026-12-25): a press sent again after
  // a lost answer appended a second "requested" row and told the rep twice. The open request is the answer, with no new
  // row and no notification. Read before the insert, so two presses racing past this read can still both write; the
  // page holds its button while it cannot tell, so that takes two tabs (sweep 2026-12-25).
  const { data: shareRows, error: shareErr } = await admin
    .from("recording_share_events")
    .select("kind, actor_id, note, created_at")
    .eq("company_id", manager.companyId)
    .eq("pitch_id", pitchId)
    .order("created_at", { ascending: true });
  if (shareErr) {
    console.error(`[recording-share] share events read failed pitch=${pitchId}: ${shareErr.message}`);
    return NextResponse.json({ error: "Could not send the request." }, { status: 500 });
  }
  const current = shareState(
    ((shareRows ?? []) as Array<Record<string, unknown>>).map(
      (r): ShareEvent => ({
        kind: r.kind as ShareEvent["kind"],
        actorId: String(r.actor_id),
        note: (r.note as string | null) ?? null,
        createdAt: String(r.created_at),
      })
    )
  );
  if (current.status === "pending") {
    return NextResponse.json({ ok: true, kind: "requested", notified: false, alreadyAsked: true });
  }

  const { error } = await admin.from("recording_share_events").insert({
    company_id: manager.companyId,
    pitch_id: pitchId,
    actor_id: manager.userId,
    kind: "requested",
    note,
  });
  if (error) {
    console.error(`[recording-share] request failed pitch=${pitchId}: ${error.message}`);
    return NextResponse.json({ error: "Could not send the request." }, { status: 500 });
  }

  // The rep has to be told, or the request is a row nobody will ever answer.
  const notified = await notifyRecordingEvent({
    companyId: manager.companyId,
    repId: String(pitch.rep_id),
    sessionId: (pitch.session_id as string | null) ?? null,
    type: "recording_share_requested",
    payload: { pitch_id: pitchId, ...(note ? { note } : {}) },
  });

  return NextResponse.json({ ok: true, kind: "requested", notified });
}
