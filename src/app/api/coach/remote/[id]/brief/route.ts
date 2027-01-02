import { NextRequest, NextResponse } from "next/server";
import { callErasedResponse, callIsErased } from "@/lib/coach/erasedRefusal";
import { currentTranscriptVersions } from "@/lib/coach/remote/currentBriefs";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { briefFromRow, runCallBrief } from "@/lib/coach/remote/callBrief";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { callBriefRunKey } from "@/lib/coach/remote/macroRunKeys";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

export const maxDuration = 60;

/**
 * /api/coach/remote/:id/brief — the call brief behind Macro Mode's Highlights and Next Meeting tabs (0303).
 *   GET  → { available, brief: null | {...}, review: null | { kept, createdAt } }
 *   POST → brief the call now (calls processed before this shipped, or a failed first read); then GET.
 * Read through the caller's client, so remote_call_briefs' RLS (owner, or a manager in the tree) is the gate.
 */
const MISSING = new Set(["PGRST205", "42P01"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function read(req: NextRequest, id: string, userId: string) {
  if (!UUID.test(id)) return { status: 404 as const, body: { error: "Call not found." } };
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return { status: 404 as const, body: { error: "Call not found." } };
  if (!isRemoteContext(session.context)) return { status: 200 as const, body: { available: true, remote: false, brief: null, review: null } };
  // Only a brief written on the call's CURRENT transcript (review 2026-12-14): after a trim the old brief cites removed
  // lines until the rebuild lands, so it is not shown; the call can be briefed again (POST).
  const current = await currentTranscriptVersions(db, [id]);
  if (!current) {
    console.error(`[call-brief] transcript version read failed session=${id}`);
    return { status: 500 as const, body: { error: "Couldn't read the call brief." } };
  }
  const { data: row, error } = await db
    .from("remote_call_briefs")
    .select("id, key_points, next_steps, next_meeting, transcript_version, created_at")
    .eq("session_id", id)
    .eq("transcript_version", current.get(id) ?? -1)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (MISSING.has(String(error.code))) return { status: 200 as const, body: { available: false, reason: "The call brief is not available on this account yet." } };
    console.error(`[call-brief] read failed session=${id}: ${error.message}`);
    return { status: 500 as const, body: { error: "Couldn't read the call brief." } };
  }
  // Which prospect this call belongs to (0303), so the tabs can offer "Add to pipeline" or show the link.
  const { data: link, error: linkErr } = await db.from("remote_prospect_calls").select("prospect_id").eq("session_id", id).maybeSingle();
  // A failed read is not "not in the pipeline" (2026-11-23): it would offer "Add to pipeline" for a call that is already
  // linked, and a second add makes a duplicate prospect.
  if (linkErr) {
    console.error(`[call-brief] prospect link read failed session=${id}: ${linkErr.message}`);
    return { status: 500 as const, body: { error: "Couldn't read the call brief." } };
  }
  let prospect: { id: string; name: string | null; status: string; nextCallDate: string | null } | null = null;
  if (link?.prospect_id) {
    const { data: pc, error: pcErr } = await db.from("remote_prospects_current").select("id, name, status, next_call_date").eq("id", link.prospect_id).maybeSingle();
    if (pcErr) {
      console.error(`[call-brief] prospect read failed session=${id}: ${pcErr.message}`);
      return { status: 500 as const, body: { error: "Couldn't read the call brief." } };
    }
    if (pc) prospect = { id: String(pc.id), name: pc.name ?? null, status: String(pc.status), nextCallDate: pc.next_call_date ?? null };
  }
  const label = session.clientLabel ?? null;
  // Who may act on this call's pipeline link and checklist: the rep who took it (0304). A manager reads.
  const isOwner = session.agentId === userId;
  if (!row) return { status: 200 as const, body: { available: true, remote: true, brief: null, review: null, prospect, label, isOwner } };
  const { data: rev, error: revErr } = await db
    .from("remote_checklist_reviews")
    .select("kept, created_at")
    .eq("brief_id", row.id)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  // A failed read must not show a reviewed checklist as unreviewed (inviting a second review).
  if (revErr) {
    console.error(`[call-brief] review read failed session=${id}: ${revErr.message}`);
    return { status: 500 as const, body: { error: "Couldn't read the call brief." } };
  }
  return {
    status: 200 as const,
    body: {
      available: true,
      remote: true,
      brief: briefFromRow(row as never),
      review: rev ? { kept: rev.kept, createdAt: rev.created_at } : null,
      prospect,
      label,
      isOwner,
    },
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-brief-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const r = await read(req, id, ctx.userId);
  return NextResponse.json(r.body, { status: r.status });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-brief-run", windowMs: 60_000, max: 6 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  // The caller must be able to see the call (RLS) before the service role is asked to read it.
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ error: "Only phone and video calls have a call brief." }, { status: 400 });
  // A brief already stored for the current transcript is answered as it is: nothing to pay for (sweep 2026-12-26).
  const stored = await read(req, id, ctx.userId);
  if (stored.status === 200 && "brief" in stored.body && stored.body.brief) return NextResponse.json(stored.body);
  // One brief run per call at a time (sweep 2026-12-26): a second press, or a press while the post-call generation is
  // briefing the call, is told it is still being worked on instead of paying for the same brief again. The post-call run
  // holds the same key for up to its own window, so a claim is cleared as stale by that window.
  return withAiRunClaim(
    { key: callBriefRunKey(id), companyId: session.companyId, maxDurationSeconds: maxDuration, holderMaxSeconds: SESSION_RUN_HOLDER_MAX_S, label: "call-brief" },
    async () => {
      const briefId = await runCallBrief(id);
      if (!briefId) {
        // An erased call has no transcript and never will: said, not "yet" (supervisor round 71).
        if (await callIsErased(db, id)) return callErasedResponse();
        return NextResponse.json({ error: "Couldn't brief this call — it may have too little transcript yet." }, { status: 422 });
      }
      const r = await read(req, id, ctx.userId);
      return NextResponse.json(r.body, { status: r.status });
    },
  );
}
