import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { assetUrlToStoragePath } from "@/lib/storage/assets";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";
import { playablePath } from "@/lib/coach/remote/trimmedAudio";
import { renderTrimmedAudio } from "@/lib/coach/remote/trimmedAudioRender";

/** ffmpeg silences a whole call here (trimmedAudioRender.ts); next.config.ts traces the binary into this function. */
export const maxDuration = 300;

/**
 * POST /api/coach/remote/:id/trimmed-audio — make sure the silenced copy for this call's active trims exists (review
 * 2026-12-13). Asked by the call's page when its stats say `audioPreparing`. Anyone who may open the call may ask (the
 * call is opened with their own client: RLS, the tree, hidden calls); the copy holds less than the recording they
 * could already hear with the cuts skipped. Answers { ready: true } — the page then reads its stats again for the link.
 * A failed trims read is a 500, never "no trims".
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-trimmed-audio", windowMs: 60_000, max: 6 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session || session.companyId !== ctx.companyId) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const sourcePath = assetUrlToStoragePath(session.audioAssetUrl);
  if (!sourcePath) return NextResponse.json({ error: "This call has no stored recording." }, { status: 409 });
  const admin = createAdminClient();
  let active;
  try {
    active = (await activeTrimsBySession(admin, ctx.companyId, [id])).get(id) ?? [];
  } catch (e) {
    console.error(`[trimmed-audio] trims read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't check this call's cut sections. Try again." }, { status: 500 });
  }
  const now = await playablePath({ companyId: ctx.companyId, sessionId: id, sourcePath, active });
  if ("path" in now) return NextResponse.json({ ready: true });
  try {
    await renderTrimmedAudio({ companyId: ctx.companyId, sessionId: id, sourcePath, active });
  } catch (e) {
    console.error(`[trimmed-audio] copy failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't prepare the recording without its cut sections. Try again in a minute." }, { status: 500 });
  }
  return NextResponse.json({ ready: true });
}
