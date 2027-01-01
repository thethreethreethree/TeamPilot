import { safeAudioType } from "@/lib/coach/remote/audioType";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { liveCallTrimmed, liveChunkStatus, liveListenNoted, noteLiveListen, noteLiveListenIfNone, readLiveChunk } from "@/lib/coach/remote/liveAudio";

// A response stays well under the 4.5 MB a function may return; chunks are about 150 to 300 KB each.
const BATCH_BYTES = 3_500_000;
const BATCH_CHUNKS = 40;
// Chunks read side by side per step of a batch.
const BATCH_STEP = 8;
const ENDED_LINE = "The call has ended. Its recording plays on this page once it is saved.";
// How long after a call ends its stored audio is still served to a listener (supervisor round 65).
const ENDED_GRACE_MS = 3 * 60_000;

/**
 * GET /api/coach/remote/:id/live-audio — listen to a phone or video call while it is live (C-CI-34, 2026-12-26).
 *
 *   no seq   → { chunks, gap? }: how many of the call's 15-second audio chunks are stored so far, in order, and gap: true
 *              when a later one is stored past a missing one (supervisor round 65).
 *   ?seq=N   → chunk N's audio, with X-Recording-Start: 1 when it begins a recording (the player starts afresh there).
 *   ?batch=1&seq=N[&until=M] → chunk N and the chunks after it (before M, when given), joined, up to BATCH_BYTES and BATCH_CHUNKS and never past the
 *              start of another recording; X-Next-Seq is the first chunk not included (cross-exam round 64: reading a
 *              long call one chunk per request ran into this route's limit of 300 a minute, so it could never be heard).
 *
 * Who may listen is decided by the caller's own RLS read of the session, the same read that shows them its live
 * transcript (a call they cannot open is a 404). Only a live remote call is played: an ended call answers 409 (its
 * recording plays from the call page once saved), and a call with any part cut is not played live at all, nor when that
 * could not be checked.
 *
 * POST first (review round 64): anyone but the call's rep starts listening by putting it on the call's record
 * (live_listens, 0609), which the rep sees on the call's page; GET serves them audio only once that is there, and writes
 * it first for a page that did not send the POST (supervisor round 66).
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
  // Supervisor round 65: for a short while after the call ends, the audio already stored is still served, so a listener
  // hears its last seconds; the count says the call has ended. After that, and for a call with no end time, it is a 409.
  const endedAgo = session.endedAt ? Date.now() - Date.parse(session.endedAt) : NaN;
  const inGrace = session.status !== "active" && Number.isFinite(endedAgo) && endedAgo > -60_000 && endedAgo <= ENDED_GRACE_MS;
  if (session.status !== "active" && !inGrace) {
    return NextResponse.json({ ended: true, error: ENDED_LINE }, { status: 409 });
  }
  try {
    if (await liveCallTrimmed(session.companyId, id)) {
      return NextResponse.json({ withheld: true, error: "Part of this call has been cut, so it isn't played live." }, { status: 403 });
    }
  } catch (e) {
    console.error(`[live-audio] trims read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't check this call just now, so it isn't played. Try again." }, { status: 503 });
  }

  if (ctx.userId !== session.agentId) {
    try {
      if (!(await liveListenNoted(session.companyId, id, ctx.userId))) {
        // A page opened before the start request existed never sends it (supervisor round 66: it was told to press
        // Listen, which could never work, and a manager listening across the update was cut off). The listen is put on
        // the call's record here instead, before any audio is served, so the rep still sees every listener. After the
        // call has ended no new listen starts, as with the start request.
        // Written only if still none, in one locked database step (cross-exam round 67: two reads at once wrote two).
        if (inGrace) return NextResponse.json({ ended: true, error: ENDED_LINE }, { status: 409 });
        await noteLiveListenIfNone(session.companyId, id, session.agentId ?? null, ctx.userId);
      }
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      return NextResponse.json({ error: "Couldn't check this call just now, so it isn't played. Try again." }, { status: 503 });
    }
  }

  const seqRaw = req.nextUrl.searchParams.get("seq");
  if (seqRaw === null) {
    try {
      const { chunks, gap } = await liveChunkStatus(session.companyId, id);
      return NextResponse.json(
        { chunks, ...(gap ? { gap: true } : {}), ...(inGrace ? { ended: true, line: ENDED_LINE } : {}) },
        { headers: { "Cache-Control": "private, no-store" } },
      );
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
  let bytes: Buffer = chunk.bytes;
  let next = seq + 1;
  if (req.nextUrl.searchParams.get("batch") === "1") {
    const parts: Buffer[] = [chunk.bytes];
    let size = chunk.bytes.length;
    let open = true;
    // &until=N: the player knows N chunks are stored, so nothing from N on is read (cross-exam round 65).
    const untilRaw = req.nextUrl.searchParams.get("until") ?? "";
    const until = /^\d{1,6}$/.test(untilRaw) && Number(untilRaw) > seq && Number(untilRaw) <= 100_001 ? Number(untilRaw) : Infinity;
    while (open && next - seq < BATCH_CHUNKS && next < until) {
      // The first chunk after the one asked for is read alone: a listener who is caught up asks for the newest chunk,
      // and fanning out there downloaded eight chunks that don't exist yet on every read (cross-exam round 65).
      const width = next === seq + 1 ? 1 : BATCH_STEP;
      const step = Array.from({ length: Math.min(width, BATCH_CHUNKS - (next - seq), until - next) }, (_, i) => next + i);
      const got = await Promise.all(step.map((n) => readLiveChunk(session.companyId, id, n)));
      for (const c of got) {
        // Stops at a chunk not stored yet, at the start of another recording (it needs a fresh player), and at the size.
        if (!c || c.start || size + c.bytes.length > BATCH_BYTES) {
          open = false;
          break;
        }
        parts.push(c.bytes);
        size += c.bytes.length;
        next += 1;
      }
    }
    bytes = Buffer.concat(parts);
  }
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      // Supervisor round 64: an audio type only, never the stored one as sent, and never run as a page if opened.
      "Content-Type": safeAudioType(chunk.contentType),
      "Content-Disposition": "attachment",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Recording-Start": chunk.start ? "1" : "0",
      "X-Next-Seq": String(next),
    },
  });
}

/**
 * POST /api/coach/remote/:id/live-audio — start listening: one row on the call's record saying who started listening
 * and when, shown to the call's rep on its page (review round 64). Nothing is written for the rep's own call or for a
 * call that would not be played (ended, cut, not accessible); a row that could not be written is a 503, and the
 * listener is not played the call.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-live-listen", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Your sign-in has ended. Sign in again." }, { status: 401 });
  const { id } = await params;
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session || !isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  }
  if (session.status !== "active") {
    return NextResponse.json({ ended: true, error: ENDED_LINE }, { status: 409 });
  }
  if (ctx.userId === session.agentId) return NextResponse.json({ noted: false });
  try {
    if (await liveCallTrimmed(session.companyId, id)) {
      return NextResponse.json({ withheld: true, error: "Part of this call has been cut, so it isn't played live." }, { status: 403 });
    }
    await noteLiveListen(session.companyId, id, session.agentId ?? null, ctx.userId);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return NextResponse.json(
      { error: "Couldn't start listening: EloState couldn't put it on the call for its rep to see, and a call isn't played without that. Try again." },
      { status: 503 },
    );
  }
  return NextResponse.json({ noted: true }, { status: 201 });
}
