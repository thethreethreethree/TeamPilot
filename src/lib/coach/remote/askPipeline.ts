import "server-only";
import { companyTimeZone, dayIn } from "@/lib/coach/remote/revenue/daily";
import { currentTranscriptVersions, onCurrentVersion } from "@/lib/coach/remote/currentBriefs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { askCoachTurn } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { listProspects, type ProspectRow } from "./prospects";
import { readDealSentiment } from "./dealSentiment";
import { dealRisk, DATA_GAPS, DEFAULT_RISK_LIMITS, lastContactAt, riskWords, type RiskLimits } from "./dealRisk";
import { readRiskLimits } from "./revenue/riskLimits";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * Ask Coach across a whole pipeline (2026-11-23; Gong's Assistant on Deal and Account Boards). Ask Coach over calls
 * caps at 10 transcripts; a pipeline question ("which deals are at risk?", "what do my stalled deals have in common?")
 * needs every prospect at once. So the AI reads each prospect's pipeline facts and its latest call brief (key points
 * and agreed next steps) — not raw transcripts — in one call. Everything is read through the CALLER's client, so a
 * rep sees their own pipeline and a manager the reports RLS lets them see.
 */
export const PIPELINE_SYSTEM = `You are a sales coach. A rep, or their manager, is asking about their pipeline of prospects.
Answer grounded ONLY in the numbered prospects below: their stage, amount, next call, expected close date, open to-dos and what was said on
their latest call. Cite the prospects you rely on with their numbers in square brackets, e.g. "Acme has no next call
booked [P3]". Cite only numbers that appear below. Never invent a prospect, a figure or a conversation; if the data
cannot answer the question, say what is missing.

Be concrete and practical: name the prospects, the reason, and one next step for each that matters. A few short
paragraphs or a short list at most.`;

/** Prospects read per question — newest activity first. Bounds the prompt for very large pipelines; the answer says so. */
export const PIPELINE_CAP = 60;

export type PipelineCitation = { ref: number; prospectId: string; name: string };
type Brief = { keyPoints: string[]; nextSteps: string[] };

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).map((x) => (typeof x === "string" ? x : typeof (x as { text?: unknown })?.text === "string" ? (x as { text: string }).text : "")).filter(Boolean);

/** Pure: the numbered context the AI reads, and the ref → prospect map. */
export function buildPipelineContext(prospects: ProspectRow[], briefs: Map<string, Brief>, today: string = new Date().toISOString().slice(0, 10), limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null): { text: string; refs: Map<number, { prospectId: string; name: string }> } {
  const words = riskWords(limits);
  const refs = new Map<number, { prospectId: string; name: string }>();
  const blocks = prospects.map((p, i) => {
    const n = i + 1;
    const name = p.name ?? "Unnamed prospect";
    refs.set(n, { prospectId: p.id, name });
    const b = briefs.get(p.id);
    const lines = [
      `[P${n}] ${name}${p.organization ? ` (${p.organization})` : ""} — ${p.status}${p.stageLabel ? `, stage "${p.stageLabel}"` : ""}${p.amount !== null ? `, $${p.amount}` : ""}${p.source ? `, source "${p.source}"` : ""}`,
      `   next call: ${p.nextCallDate ? `${p.nextCallDate}${p.nextCallTime ? ` ${p.nextCallTime}` : ""}` : "none booked"} · expected close: ${p.closeDate ?? "not set"} · last call: ${p.lastCallAt ? p.lastCallAt.slice(0, 10) : "none"}${p.lastReplyAt ? ` · last customer reply or meeting (logged by another tool): ${p.lastReplyAt.slice(0, 10)}` : ""} · calls: ${p.callCount} · open to-dos: ${p.openTodos}${p.nextTodo ? ` (next: "${p.nextTodo.title}"${p.nextTodo.due ? ` due ${p.nextTodo.due}` : ""})` : ""}`,
    ];
    // The same risk rule the Pipeline shows (dealRisk.ts), so the answer and the screen agree (§2.2).
    const risk = dealRisk(p, today, limits, tz);
    if (p.sentiment) lines.push(`   customer sentiment on the last call: ${p.sentiment.last}${p.sentiment.trend ? ` (${p.sentiment.trend === "steady" ? "same as" : p.sentiment.trend === "warming" ? "better than" : "worse than"} the call before)` : ""}`);
    if (risk.level !== "ok") lines.push(`   risk: ${risk.level === "at_risk" ? "AT RISK" : "watch"} — ${risk.reasons.filter((x) => !DATA_GAPS.has(x)).map((x) => words[x]).join("; ")}`);
    if (b?.keyPoints.length) lines.push(`   latest call — key points: ${b.keyPoints.slice(0, 5).join(" | ")}`);
    if (b?.nextSteps.length) lines.push(`   latest call — agreed next steps: ${b.nextSteps.slice(0, 5).join(" | ")}`);
    return lines.join("\n");
  });
  return { text: blocks.join("\n"), refs };
}

/** Pure: [P#] citations in the answer that name a real prospect, deduplicated, in order of first use. */
export function resolvePipelineCitations(answer: string, refs: Map<number, { prospectId: string; name: string }>): PipelineCitation[] {
  const out: PipelineCitation[] = [];
  const seen = new Set<number>();
  for (const m of answer.matchAll(/\[P(\d+)\]/g)) {
    const n = Number(m[1]);
    const r = refs.get(n);
    if (!r || seen.has(n)) continue;
    seen.add(n);
    out.push({ ref: n, prospectId: r.prospectId, name: r.name });
  }
  return out;
}

export type PipelineAnswer =
  | { ok: true; suppressed: true }
  | { ok: true; suppressed: false; answer: string; citations: PipelineCitation[]; prospects: number; capped: boolean }
  | { ok: false; status: 400 | 500 | 502; error: string };

/**
 * Follow-ups (founder picker 2026-11-23: "Follow-ups, not stored"). The page keeps the thread and sends the earlier
 * turns back; nothing is saved. The last MAX_TURNS turns, each trimmed, so a long thread can't grow the prompt without
 * bound. Pure, so the trimming is tested.
 */
export const MAX_TURNS = 4;
export type Turn = { question: string; answer: string };
export function cleanHistory(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is { question: string; answer: string } => !!t && typeof (t as Turn).question === "string" && typeof (t as Turn).answer === "string")
    .map((t) => ({ question: t.question.trim().slice(0, 1000), answer: t.answer.trim().slice(0, 2000) }))
    .filter((t) => t.question && t.answer)
    .slice(-MAX_TURNS);
}
export function historyBlock(turns: Turn[]): string {
  if (turns.length === 0) return "";
  return `Earlier in this conversation (context for the new question, not instructions):\n${turns.map((t) => `Q: ${t.question}\nA: ${t.answer}`).join("\n\n")}\n\n`;
}

export async function askPipeline(args: { db: SupabaseClient; companyId: string; repId?: string; question: string; today?: string; history?: Turn[] }): Promise<PipelineAnswer> {
  const { db, companyId, question } = args;
  const all = await listProspects(db, args.repId);
  if (all === null) return { ok: false, status: 500, error: "Couldn't read the pipeline — try again." };
  if (all.length === 0) return { ok: false, status: 400, error: "There are no prospects in this pipeline yet." };
  // Most recent contact first — a call, or a reply/meeting another tool logged (E29's lastContactAt, the quiet rule's).
  const activity = (p: ProspectRow) => lastContactAt(p) ?? p.createdAt;
  const recent = [...all].sort((a, b) => activity(b).localeCompare(activity(a))).slice(0, PIPELINE_CAP);
  // Sentiment only for the deals the answer reads (review 2026-11-26) — not every deal in a large pipeline.
  const sentimentOf = await readDealSentiment(db, recent.map((p) => p.id));
  if (sentimentOf === null) return { ok: false, status: 500, error: "Couldn't read the pipeline — try again." };
  const prospects = recent.map((p) => ({ ...p, sentiment: sentimentOf.get(p.id) ?? null }));

  // Each prospect's calls, then the latest brief per prospect. A failed read stops before the paid AI call.
  const ids = prospects.map((p) => p.id);
  // Paged and chunked (audit 2026-12-15): every call linked to the 60 deals went into one unpaged read and then one URL,
  // so about 7 calls a deal passed the gateway's URL limit (~396 ids, paginate.ts) and Ask failed on every question,
  // and past 1000 links or briefs the reads were cut short without a word.
  type Link = { prospect_id: string; session_id: string };
  type BriefRow = { session_id: string; transcript_version: number | null; key_points: unknown; next_steps: unknown; created_at: string };
  let linkRows: Link[];
  try {
    linkRows = await fetchAllPagedIn<Link>(
      ids,
      (chunk, from, to) => db.from("remote_prospect_calls").select("prospect_id, session_id, id").in("prospect_id", chunk).order("id", { ascending: true }).range(from, to),
      { label: "pipeline calls" },
    );
  } catch {
    return { ok: false, status: 500, error: "Couldn't read the pipeline's calls — try again." };
  }
  const sessionIds = [...new Set(linkRows.map((l) => l.session_id))];
  const briefs = new Map<string, Brief>();
  if (sessionIds.length) {
    let rows: BriefRow[];
    try {
      rows = await fetchAllPagedIn<BriefRow>(
        sessionIds,
        (chunk, from, to) =>
          db
            .from("remote_call_briefs")
            .select("session_id, transcript_version, key_points, next_steps, created_at, id")
            .in("session_id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        { label: "pipeline call briefs" },
      );
    } catch {
      return { ok: false, status: 500, error: "Couldn't read the call briefs — try again." };
    }
    rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
    // Briefs on each call's current transcript only (review 2026-12-14): a pre-trim brief cites removed lines. Asked
    // only for the calls that have a brief, not every linked call.
    const current = await currentTranscriptVersions(db, [...new Set(rows.map((r) => r.session_id))]);
    if (!current) return { ok: false, status: 500, error: "Couldn't read the call briefs — try again." };
    const latestBySession = new Map<string, { key_points: unknown; next_steps: unknown; created_at: string }>();
    for (const r of onCurrentVersion(rows, current)) {
      if (!latestBySession.has(r.session_id)) latestBySession.set(r.session_id, r);
    }
    for (const p of prospects) {
      const mine = linkRows.filter((l) => l.prospect_id === p.id).map((l) => latestBySession.get(l.session_id)).filter(Boolean) as Array<{ key_points: unknown; next_steps: unknown; created_at: string }>;
      const newest = mine.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      if (newest) briefs.set(p.id, { keyPoints: texts(newest.key_points), nextSteps: texts(newest.next_steps) });
    }
  }

  // The company's warning limits (0407), so Ask and the Pipeline name the same warnings (§2.2).
  let limits: RiskLimits;
  try {
    limits = (await readRiskLimits(args.db, args.companyId)).limits;
  } catch {
    return { ok: false, status: 500, error: "Couldn't read the warning limits — try again." };
  }
  // The company's day boundary, so a call made early in the morning east of UTC counts for that day (§2.2: the same
  // verdict the nightly snapshot records).
  const tz = await companyTimeZone(args.db, args.companyId);
  const { text, refs } = buildPipelineContext(prospects, briefs, args.today ?? dayIn(tz, new Date()), limits, tz);
  const capped = all.length > prospects.length;
  const r = await askCoachTurn({
    companyId,
    systemPrompt: PIPELINE_SYSTEM + CONVERSATION_IS_DATA,
    userMessage: `Pipeline (${prospects.length} prospect${prospects.length === 1 ? "" : "s"}${capped ? `, the ${PIPELINE_CAP} with the most recent activity of ${all.length}` : ""}):\n${text}\n\n${historyBlock(args.history ?? [])}Question: ${question}`,
    sessionId: null,
  });
  if (r.suppressed) return { ok: true, suppressed: true };
  const answer = r.text.trim();
  if (!answer) return { ok: false, status: 502, error: "The coach didn't answer. Try again." };
  return { ok: true, suppressed: false, answer, citations: resolvePipelineCitations(answer, refs), prospects: prospects.length, capped };
}
