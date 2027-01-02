import "server-only";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { customBriefCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { loadLines, numberedTranscript } from "./followThrough";
import { unreadFor, unreadSmartCalls } from "./smartScans";
import { CUSTOM_BRIEF_SYSTEM, parseAnswers, questionsBlock, sectionTrackers, trackerAnswer, type Answer, type Section } from "./briefTemplates";

/**
 * Run a brief template on one call's CURRENT transcript and store the answers (0364). Once per (call, template,
 * transcript version): a stored run is returned as it is. The caller has already decided the person may open the call.
 * Returns the answers, "empty" (no usable transcript), "suppressed" (the AI is off for this account), or null (failed).
 */
export type RunResult = { answers: Answer[]; transcriptVersion: number; createdAt: string } | "empty" | "suppressed" | null;

export async function runBriefTemplate(
  admin: SupabaseClient,
  args: { companyId: string; userId: string; session: { id: string; companyId: string; agentId: string; startedAt: string; audioStartedAt: string | null }; template: { id: string; sections: Section[] } },
): Promise<RunResult> {
  const { session, template } = args;
  const loaded = await loadLines(admin, session.id, audioBaseIso(session.startedAt, session.audioStartedAt) ?? session.startedAt);
  if (!loaded || loaded.lines.length < 2) return "empty";
  const stored = async () => {
    const { data, error } = await admin
      .from("custom_briefs")
      .select("answers, transcript_version, created_at")
      .eq("company_id", session.companyId)
      .eq("session_id", session.id)
      .eq("template_id", template.id)
      .eq("transcript_version", loaded.version)
      .maybeSingle();
    if (error) return null;
    return data ? { answers: data.answers as Answer[], transcriptVersion: Number(data.transcript_version), createdAt: String(data.created_at) } : undefined;
  };
  // C-AI-03: tracker sections are read fresh every time (a tracker may scan after the brief first ran), never frozen.
  const hits = await loadTrackerHits(admin, session.id, loaded.version, sectionTrackers(template.sections));
  if (hits === null) return null;
  const fresh = (r: { answers: Answer[]; transcriptVersion: number; createdAt: string }) => ({ ...r, answers: withTrackerAnswers(r.answers, template.sections, hits, loaded.lines) });
  const had = await stored();
  if (had === null) return null;
  if (had) return fresh(had);
  const answers = await answerSections(args.companyId, session.id, template.sections, loaded.lines, hits);
  if (answers === "suppressed") return "suppressed";
  // A reply that isn't a usable answer list is a failure, not "nothing discussed": nothing is stored, so it can be run again.
  if (!answers) return null;
  // A plain insert: the table has an UPDATE rule, so ON CONFLICT is refused; a concurrent run's row is read back.
  // Filed under the CALL's company (review 2026-11-26), so erasure — which matches the call's company — always finds it.
  const { error } = await admin.from("custom_briefs").insert({
    company_id: session.companyId,
    session_id: session.id,
    rep_id: session.agentId,
    template_id: template.id,
    transcript_version: loaded.version,
    answers,
    created_by: args.userId,
  });
  if (error && error.code !== "23505") {
    console.error(`[custom-brief] store failed session=${session.id}: ${error.message}`);
    return null;
  }
  const back = await stored();
  return back ? fresh(back) : null;
}

/** `unread` (supervisor round 80): the smart trackers this call was never read for (unreadSmartCalls), so no line means
 * "not read yet", not "wasn't heard". */
export type TrackerHits = Map<string, Array<{ seq: number; matched: string }>> & { unread?: ReadonlySet<string> };

/**
 * Where these trackers were heard on this transcript version (C-AI-03). Read with the client the caller passes — the
 * run's admin client after the call's access check, or the manager's own in a preview. null is a failed read.
 */
export async function loadTrackerHits(db: SupabaseClient, sessionId: string, version: number, trackerIds: string[]): Promise<TrackerHits | null> {
  const out: TrackerHits = new Map();
  if (!trackerIds.length) return out;
  // Every hit, paged (review 2026-12-20): one call capped at 1,000 let a tracker on a common phrase fill the read, and a
  // second tracker heard later in the call read as never heard. Bounded: a template holds a handful of trackers (MAX_SECTIONS = 8), which also bounds the kinds read below.
  const { data, error } = await fetchAllPagedResult<{ tracker_id: string; seq: number; matched: string }>(
    (from, to) =>
      db
        .from("tracker_hits")
        .select("id, tracker_id, seq, matched")
        .eq("session_id", sessionId)
        .eq("transcript_version", version)
        .in("tracker_id", trackerIds)
        .order("seq")
        .order("id")
        .range(from, to),
    { label: "brief tracker hits", maxRows: 50_000 },
  );
  if (error) {
    console.error(`[custom-brief] tracker hits read failed session=${sessionId}: ${error.message}`);
    return null;
  }
  for (const h of (data ?? []) as Array<{ tracker_id: string; seq: number; matched: string }>) {
    const k = String(h.tracker_id);
    out.set(k, [...(out.get(k) ?? []), { seq: Number(h.seq), matched: String(h.matched ?? "") }]);
  }
  // A smart tracker whose read of this call failed or didn't run (0561, 0627) never heard it: which of these are smart,
  // then whether the call is unread for each. A failed read is a failed read, never "wasn't heard".
  const { data: kinds, error: kErr } = await db.from("keyword_trackers").select("id, kind").in("id", trackerIds);
  if (kErr) {
    console.error(`[custom-brief] tracker kinds read failed session=${sessionId}: ${kErr.message}`);
    return null;
  }
  const smart = ((kinds ?? []) as Array<{ id: string; kind: string | null }>).filter((t) => t.kind === "smart").map((t) => String(t.id));
  if (smart.length) {
    const u = await unreadSmartCalls(db, [sessionId]);
    if (!u) return null;
    out.unread = new Set(smart.filter((t) => unreadFor(u, t)?.has(sessionId)));
  }
  return out;
}

/** Each tracker section's answer replaced by where its tracker was heard; the other answers as they are. Pure. */
export function withTrackerAnswers(answers: Answer[], sections: Section[], hits: TrackerHits, lines: Lines): Answer[] {
  return answers.map((a, i) => {
    const t = sections[i]?.trackerId;
    return t ? trackerAnswer(sections[i]!, hits.get(t) ?? [], lines, !!hits.unread?.has(t)) : a;
  });
}

type Lines = NonNullable<Awaited<ReturnType<typeof loadLines>>>["lines"];

/**
 * The one AI step behind a template run and a preview (C-AI-04): ask the sections of these lines and keep the answers
 * that cite lines of the call. "suppressed" is the coach's own verdict, passed on (§2.2); null is an unusable reply.
 */
export async function answerSections(companyId: string, sessionId: string, sections: Section[], lines: Lines, hits: TrackerHits = new Map()): Promise<Answer[] | "suppressed" | null> {
  // C-AI-03: only the questions without a tracker go to the AI; a template of tracker sections alone calls no AI.
  const asked = sections.filter((s) => !s.trackerId);
  let ai: Answer[] = [];
  if (asked.length) {
    const r = await customBriefCoach({
      companyId,
      systemPrompt: CUSTOM_BRIEF_SYSTEM + CONVERSATION_IS_DATA,
      userMessage: `Questions:\n${questionsBlock(asked)}\n\nTranscript:\n${numberedTranscript(lines)}`,
      sessionId,
    });
    if (r.suppressed) return "suppressed";
    if (!r.text.trim()) return null;
    const parsed = parseAnswers(r.text, asked, lines);
    if (!parsed) return null;
    const atOf = new Map(lines.map((l) => [l.seq, l.atMs]));
    ai = parsed.map((a) => ({ ...a, atMs: a.seqs.map((q) => atOf.get(q) ?? null) }));
  }
  let k = 0;
  return sections.map((s) => (s.trackerId ? trackerAnswer(s, hits.get(s.trackerId) ?? [], lines, !!hits.unread?.has(s.trackerId)) : ai[k++]!));
}
