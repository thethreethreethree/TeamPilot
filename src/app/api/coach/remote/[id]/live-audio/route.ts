import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { liveCallTrimmed, liveChunkCount, readLiveChunk } from "@/lib/coach/remote/liveAudio";

/**
 * GET /api/coach/remote/:id/live-audio — listen to a phone or video call while it is live (C-CI-34, 2026-12-26).
 *
 *   no seq   → { chunks }: how many of the call's 15-second audio chunks are stored so far, in order.
 *   ?seq=N   → chunk N's audio, with X-Recording-Start: 1 when it begins a recording (the player starts afresh there).
 *
 * Who may listen is decided by the caller's own RLS read of the session, the same read that shows them its live
 * transcript (a call they cannot open is a 404). Only a live remote call is played: an ended call answers 409 (its
 * recording plays from the call page once saved), and a call with any part cut is not played live at all, nor when that
 * could not be checked.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-live-audio", windowMs: 60_000, max: 300 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Your sign-in has ended. Sign in again." }, { status: 401 });
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());

  const session = await getSession(id, db);
  if (!session || !isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  }
  if (session.status !== "active") {
    return NextResponse.json({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }, { status: 409 });
  }
  try {
    if (await liveCallTrimmed(session.companyId, id)) {
      return NextResponse.json({ withheld: true, error: "Part of this call has been cut, so it isn't played live." }, { status: 403 });
    }
  } catch (e) {
    console.error(`[live-audio] trims read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't check this call just now, so it isn't played. Try again." }, { status: 503 });
  }

  const seqRaw = req.nextUrl.searchParams.get("seq");
  if (seqRaw === null) {
    try {
      return NextResponse.json({ chunks: await liveChunkCount(session.companyId, id) }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      return NextResponse.json({ error: "Couldn't read the call's audio just now." }, { status: 503 });
    }
  }
  const seq = Number(seqRaw);
  if (!/^\d{1,6}$/.test(seqRaw) || !Number.isInteger(seq) || seq > 100_000) {
    return NextResponse.json({ error: "Invalid chunk." }, { status: 400 });
  }
  const chunk = await readLiveChunk(session.companyId, id, seq);
  if (!chunk) return NextResponse.json({ error: "That part of the call isn't stored yet." }, { status: 404 });
  return new NextResponse(new Uint8Array(chunk.bytes), {
    status: 200,
    headers: {
      "Content-Type": chunk.contentType,
      "Cache-Control": "private, no-store",
      "X-Recording-Start": chunk.start ? "1" : "0",
    },
  });
}
