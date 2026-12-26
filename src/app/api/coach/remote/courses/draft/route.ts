import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { courseDraftCoach } from "@/lib/claude";
import { COURSE_DRAFT_SYSTEM, SOURCE_MAX, SOURCE_MIN, TOPIC_MAX, draftPrompt, parseCourseDraft, sourceParagraphs } from "@/lib/coach/remote/courseDraft";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { courseDraftRunKey } from "@/lib/coach/remote/askRunKey";

/**
 * POST /api/coach/remote/courses/draft { source, topic? } (managers) — the AI course builder (Gong C-ENAB-22). Drafts a
 * course — lessons and a quiz — from the manager's own pasted training material, and returns it for the course editor.
 * Nothing is stored here: the manager reads, changes and saves it through the ordinary course save (POST ../), so a
 * draft is never a course until a person made it one (§3.3). The material is the manager's, not calls (no erasure
 * reach, no hidden-call check needed). The AI-off verdict comes from the call itself (r.suppressed, §2.2). The same
 * material pressed again while the first course is drafted is a 409 busy answer, not a second paid draft
 * (askRunKey.courseDraftRunKey, sweep 2026-12-26).
 */
// A full course draft (up to 4,000 tokens) can take longer than Vercel's short default.
export const maxDuration = 90;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-course-draft", windowMs: 60_000, max: 5 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  let b: { source?: unknown; topic?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const source = typeof b.source === "string" ? b.source.trim() : "";
  const topic = typeof b.topic === "string" && b.topic.trim() ? b.topic.trim() : null;
  if (source.length < SOURCE_MIN || source.length > SOURCE_MAX) return NextResponse.json({ error: `Paste ${SOURCE_MIN.toLocaleString("en-US")} to ${SOURCE_MAX.toLocaleString("en-US")} characters of your training material.` }, { status: 400 });
  if (topic && topic.length > TOPIC_MAX) return NextResponse.json({ error: `Keep the focus under ${TOPIC_MAX} characters.` }, { status: 400 });
  return withAiRunClaim({ key: courseDraftRunKey(mgr.userId, { source, topic }), companyId: mgr.companyId, maxDurationSeconds: maxDuration, label: "course-draft" }, async () => {
    const paras = sourceParagraphs(source);
    const r = await courseDraftCoach({ companyId: mgr.companyId, systemPrompt: COURSE_DRAFT_SYSTEM, userMessage: draftPrompt(topic, paras) });
    if (r.suppressed) return NextResponse.json({ error: "The AI is off for your company, so it can't draft a course. Write it by hand with New course." }, { status: 409 });
    const draft = parseCourseDraft(r.text, paras.length);
    if (!draft) {
      console.error(`[course-draft] unusable draft company=${mgr.companyId} model=${r.model}`);
      return NextResponse.json({ error: "The AI couldn't draft a course from that material. Try more text, or write it by hand." }, { status: 502 });
    }
    return NextResponse.json({ draft });
  });
}
