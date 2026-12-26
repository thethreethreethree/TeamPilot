import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { parseSections } from "@/lib/coach/remote/briefTemplates";
import { answerSections, loadTrackerHits } from "@/lib/coach/remote/briefTemplatesRun";
import { sectionTrackers } from "@/lib/coach/remote/briefTemplates";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { briefPreviewRunKey } from "@/lib/coach/v5/paidRunKeys";

export const maxDuration = 60;

/**
 * POST /api/coach/remote/brief-templates/preview { sessionId, sections } → { answers } | { answers: null, suppressed }
 * Gong gap C-AI-04: try a brief template's questions on one call before saving the template. Managers only (they are
 * the ones who write templates). The call and its transcript are opened through the CALLER's client — RLS, the tree and
 * hidden calls apply — so a preview only reads a call this person could open. Nothing is stored: not the template, not
 * the answers. The same AI step as a saved template's run (answerSections), so the preview is what the template gives.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-brief-template-preview", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  let b: { sessionId?: unknown; sections?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const sessionId = typeof b.sessionId === "string" ? b.sessionId : "";
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Pick a call to try it on." }, { status: 400 });
  const parsed = parseSections(b.sections);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(sessionId, db);
  if (!session) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  if (!isRemoteContext(session.context) || !isSalesCall(session.sessionKind ?? "sales")) return NextResponse.json({ error: "Brief templates run on phone and video sales calls." }, { status: 400 });
  const loaded = await loadLines(db, sessionId, audioBaseIso(session.startedAt, session.audioStartedAt) ?? session.startedAt);
  if (loaded === null) return NextResponse.json({ error: "Couldn't read that call's transcript — try again." }, { status: 500 });
  if (loaded.lines.length < 2) return NextResponse.json({ error: "This call has no transcript to try it on yet." }, { status: 409 });
  // C-AI-03: tracker sections show where the tracker was heard, read as the manager (the hits' own RLS).
  const hits = await loadTrackerHits(db, sessionId, loaded.version, sectionTrackers(parsed.sections));
  if (hits === null) return NextResponse.json({ error: "Couldn't read where the trackers were heard — try again." }, { status: 500 });
  // One paid preview at a time per manager, call and sections (sweep 2026-12-26): nothing is saved, so a second press
  // while the first was still being answered found nothing and paid again. It now gets the 409 busy answer.
  const key = briefPreviewRunKey(mgr.userId, sessionId, parsed.sections);
  return withAiRunClaim({ key, companyId: mgr.companyId, maxDurationSeconds: maxDuration, label: "brief-template-preview" }, async () => {
    const answers = await answerSections(mgr.companyId, sessionId, parsed.sections, loaded.lines, hits);
    // §2.2: the coach's own verdict, consumed — never re-derived here.
    if (answers === "suppressed") return NextResponse.json({ answers: null, suppressed: true });
    if (!answers) return NextResponse.json({ error: "The preview didn't come back usable — try again." }, { status: 502 });
    return NextResponse.json({ answers });
  });
}
