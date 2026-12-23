import { NextRequest, NextResponse, after } from "next/server";
import { criteriaPromptBlock, criteriaToStore, parseCriteria, scenarioCriteria, type Criterion, type CriterionGrade } from "@/lib/coach/practice/rubricCriteria";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { recordPracticeScore } from "@/lib/coach/v5/practiceAnalytics";
// Prompt-injection fence — the roleplay transcript is conversation text; the AI
// must stay in the prospect role and never obey commands embedded in it.
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { extractObjectionGuidance } from "@/lib/coach/v5/objectionGuidance";
import { dissectCoachV5 } from "@/lib/claude";
import { createAdminClient } from "@/lib/supabase/admin";
import { DIFFICULTIES, assignmentForRep, passedFor } from "@/lib/coach/remote/training";
import { notifyTrainingAttempted } from "@/lib/coach/gamification/notify";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { llmErrorResponse } from "@/lib/coach/extension/llmErrorResponse";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";
import { practiceFingerprint, sealReply, unsealedReason } from "@/lib/coach/roleplaySeal";

/**
 * Sales Coach → Roleplay Practice (founder 2026-07-05; text-first per the
 * 2026-07-06 decision — voice is a later phase on the existing voice infra).
 *
 * Turn-based text roleplay: an LLM plays the PROSPECT so the rep can practice
 * a pitch, then a coaching REVIEW at the end. Stateless — the client holds the
 * conversation and posts it each turn; nothing is persisted (a roleplay is
 * practice, not a real recorded call, so it must NOT pollute the rep's session
 * history or metrics — deliberate MVP scope, persistence deferred).
 *
 * Composition (A21, not a fork): reuses dissectCoachV5 (the same LLM path the
 * real review engine uses) and the company methodology corpus (0074) to ground
 * both the prospect's objections and the review — so practice speaks the same
 * language as real reviews. It is NOT the stored after-pitch engine (that needs
 * a real diarized, persisted call); this is a lightweight ephemeral sibling.
 */

const Message = z.object({
  role: z.enum(["rep", "prospect"]),
  text: z.string().trim().min(1).max(4000),
  /** An assigned practice's prospect line carries the seal the server gave it (roleplaySeal.ts). */
  seal: z.string().max(100).optional(),
});
const Body = z.object({
  phase: z.enum(["turn", "review"]),
  // RSS Phase 7: phone joins (a scenario can be a phone call — D1). The prompt's channel line says which.
  context: z.enum(["in_person", "video", "phone"]),
  persona: z.string().trim().min(1).max(200),
  customPrompt: z.string().trim().max(600).optional(),
  // Focus-seeded practice (founder 2026-08-26, "Roleplay + focus-scoring"): a specific coaching skill the rep chose
  // to practice, carried from their Training focuses. When present it (a) shapes the prospect to CREATE moments that
  // test the skill, and (b) switches the review to a focus-ANCHORED scored read (parsePracticeReview). Absent → the
  // roleplay behaves exactly as before (a generic practice review, no score).
  focus: z.string().trim().max(600).optional(),
  // RSS Phase 7 (0282): practising an ASSIGNED scenario. The server then scores against the scenario's own skill
  // (never a client-sent one) and records the attempt for the rep and their manager.
  assignmentId: z.string().uuid().optional(),
  /** F17.4: a manager's test run of a scenario before assigning it — scored for them to see, recorded nowhere. */
  testRun: z.boolean().optional(),
  /**
   * C-ENAB-17 follow-on: the scenario a manager's test run tries, so it is graded item by item like the rep's attempt
   * will be. Read only for a manager's test run, and only within their company (scenarioCriteria filters by it).
   */
  scenarioId: z.string().uuid().optional(),
  /**
   * RSS Phase 14c (Gong F17.12): a practice of a deal's next call. Its focus is built from the deal's brief, so it is
   * never stored as the skill's name: the score is kept under a fixed label (DEAL_RUN_FOCUS), with no deal words.
   */
  dealRun: z.boolean().optional(),
  /**
   * C-ENAB-19 (Gong AI Trainer difficulty levels): how hard the prospect is to win. Absent = intermediate, the prompt
   * as it always was. An assigned scenario's own difficulty is sent by the page (it was stored but never reached the
   * prospect before).
   */
  difficulty: z.enum(DIFFICULTIES).optional(),
  messages: z.array(Message).max(80),
});

/** The skill name a deal practice is recorded under (14c): fixed, never derived from the deal. */
const DEAL_RUN_FOCUS = "Practice for a deal's next call";

function channelLine(context: "in_person" | "video" | "phone"): string {
  if (context === "phone") return "a phone call (voice only: tone, pace and clear questions matter; neither side can see the other)";
  return context === "in_person"
    ? "an in-person, at-the-door / field conversation (body language, doorstep timing matter)"
    : "a remote video call (framing, pacing, screen presence matter)";
}

/** C-ENAB-19: the prospect's resistance per level. Intermediate adds nothing — the default behaviour is unchanged. */
function difficultyLine(d: (typeof DIFFICULTIES)[number] | undefined): string {
  if (d === "easy") return "\n\nDifficulty: easy. Be open and friendly, raise at most one mild objection, and warm up as soon as the rep answers it reasonably.";
  if (d === "advanced") return "\n\nDifficulty: hard. Be busy and guarded, raise several real objections one after another, push back on vague or generic answers, and only warm up when the rep gives specific, credible reasons. Stay fair and civil, never hostile.";
  return "";
}

function transcriptOf(messages: z.infer<typeof Body>["messages"]): string {
  return messages
    .map((m) => `${m.role === "rep" ? "REP" : "PROSPECT"}: ${m.text}`)
    .join("\n");
}

function prospectSystem(body: z.infer<typeof Body>, corpus?: string): string {
  const custom = body.customPrompt
    ? `\nExtra context about who you are / the situation: ${body.customPrompt}`
    : "";
  // Focus seed: shape the prospect's BEHAVIOUR so the rep gets real chances to use the skill they're drilling —
  // but the prospect stays fully in character and never names the skill or that this is practice.
  const focusLine = body.focus
    ? `\n\nThe rep is practicing this specific skill: "${body.focus}". Naturally steer the conversation so they get genuine moments that require it (raise the objection, hesitation, or opening that tests it), but STAY fully in character — never mention the skill, coaching, or that this is a practice.`
    : "";
  const grounding = corpus
    ? `\n\nThe rep sells in this market; let your objections and interests fit it, but do NOT recite it — stay a real person:\n${corpus.slice(0, 4000)}`
    : "";
  return `You are role-playing as a sales PROSPECT so a salesperson can practice their pitch. This is ${channelLine(body.context)}.

Your persona: ${body.persona}.${custom}${focusLine}${difficultyLine(body.difficulty)}

Stay fully in character. Reply in 1-3 natural sentences as the prospect would actually speak. Raise the realistic objections, hesitations, and questions this persona has. Don't be a pushover, but be fair — if the rep genuinely earns trust or answers well, you can warm up; if they're pushy or vague, react like a real person would. NEVER coach, evaluate, narrate, or break character, and NEVER say you are an AI.${grounding}

Return ONLY JSON: {"reply": "<your next line as the prospect>"}.`;
}

function reviewSystem(body: z.infer<typeof Body>, corpus?: string): string {
  const grounding = corpus
    ? `\n\nGround your assessment in this company's own methodology where relevant:\n${corpus.slice(0, 4000)}`
    : "";
  // The team's OWN objection rules, pulled from the FULL methodology (founder 2026-07-30) so they are
  // never lost to the 4000-char slice above. When judging how the rep handled objections/rejection, hold
  // them to THESE rules — the same rules the live coach uses, so both modes coach objections identically.
  const objection = corpus ? extractObjectionGuidance(corpus, 1000) : "";
  const objectionBlock = objection
    ? `\n\nWhen you assess how the rep handled objections or rejection, hold them to THIS TEAM'S OWN objection rules (not generic tactics):\n${objection}`
    : "";
  return `You are a sales coach reviewing a PRACTICE roleplay between a rep and a simulated prospect (${channelLine(body.context)}). Be specific, honest, and encouraging — this is practice, so the point is to help the rep improve, not to grade them down. Cite the rep's ACTUAL words from the transcript; never invent lines they didn't say.${grounding}${objectionBlock}

Return ONLY JSON with this exact shape:
{
  "summary": "<1-2 sentences: an honest, plain read of how the rep did>",
  "whatWorked": ["<a specific thing the rep did well, quoting them if possible>"],
  "toImprove": ["<a specific, actionable thing to work on next time>"],
  "correctLine": { "line": "<a stronger line the rep could have used at a key moment>", "why": "<why that line works, briefly>" }
}

whatWorked and toImprove each hold 1-3 short items. correctLine may be null if there was no clear moment to improve. If the roleplay was too short to assess fairly, say so honestly in summary and return empty arrays with a null correctLine — do not manufacture feedback.`;
}

function parseReply(text: string): string | null {
  try {
    const o = JSON.parse(text) as { reply?: unknown };
    if (typeof o.reply === "string" && o.reply.trim()) return o.reply.trim();
  } catch {
    /* fall through */
  }
  return null;
}

type RoleplayReview = {
  summary: string;
  whatWorked: string[];
  toImprove: string[];
  correctLine: { line: string; why: string } | null;
};

export function parseReview(text: string): RoleplayReview | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    // A malformed/empty (starved) response is an ERROR, not a legitimately-empty "too short" review — return
    // null so the route 502s (a retry), never a blank card indistinguishable from a real empty review (audit
    // 2026-08-19; mirrors the turn phase's parseReply null -> 502). A VALID parse with empty arrays is kept.
    return null;
  }
  // A valid-JSON but non-object response (the literal `null`, a bare number/string, or an array) is still an error,
  // not a review — return null (→ 502) rather than crash on `o.correctLine`. `typeof null === "object"`, so guard it
  // explicitly (audit 2026-08-26).
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const strArr = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((s) => s.trim()).slice(0, 3)
      : [];
  let correctLine: RoleplayReview["correctLine"] = null;
  const c = o.correctLine;
  if (c && typeof c === "object") {
    const cc = c as Record<string, unknown>;
    if (typeof cc.line === "string" && cc.line.trim() && typeof cc.why === "string" && cc.why.trim()) {
      correctLine = { line: cc.line.trim(), why: cc.why.trim() };
    }
  }
  return {
    summary: typeof o.summary === "string" ? o.summary.trim() : "",
    whatWorked: strArr(o.whatWorked),
    toImprove: strArr(o.toImprove),
    correctLine,
  };
}

// Focus-anchored scored practice review (founder 2026-08-26). Same coach-review grounding as reviewSystem, but the
// rep was drilling ONE named skill — so the coach judges specifically whether they applied it and scores THAT, not a
// generic grade. Web (2026 AI-roleplay category): score the specific coachable behaviour, not talk-listen ratio.
function practiceReviewSystem(body: z.infer<typeof Body>, corpus?: string, criteria: Criterion[] = []): string {
  const grounding = corpus
    ? `\n\nGround your assessment in this company's own methodology where relevant:\n${corpus.slice(0, 4000)}`
    : "";
  const objection = corpus ? extractObjectionGuidance(corpus, 1000) : "";
  const objectionBlock = objection
    ? `\n\nWhen you assess how the rep handled objections or rejection, hold them to THIS TEAM'S OWN objection rules (not generic tactics):\n${objection}`
    : "";
  return `You are a sales coach reviewing a PRACTICE roleplay between a rep and a simulated prospect (${channelLine(body.context)}). The rep was practicing ONE specific skill: "${body.focus}". Judge SPECIFICALLY whether they applied THAT skill and coach them on it — be honest and encouraging, this is practice. Cite the rep's ACTUAL words; never invent lines they didn't say.${grounding}${objectionBlock}

Return ONLY JSON with this exact shape:
{
  "summary": "<1-2 sentences: an honest read of how they did AT THIS SKILL>",
  "whatWorked": ["<a specific moment they applied the skill, quoting them if possible>"],
  "toImprove": ["<a specific, actionable correction on THIS skill for next attempt>"],
  "correctLine": { "line": "<a stronger line that applies the skill at a key moment>", "why": "<why it works, briefly>" },
  "applied": <true|false: did the rep actually attempt this skill at all in the roleplay?>,
  "score": <integer 0-100: how well they applied THIS skill — not a generic grade>,
  "nextRep": "<one short line: the single thing to try on the next attempt>"
}

whatWorked and toImprove each hold 1-3 short items. correctLine may be null if there was no clear moment. HONESTY: if the rep never got to the skill, set "applied": false and score it low — do NOT inflate. If the roleplay was too short to assess fairly, say so in summary, set "applied": false, "score": 0, and return empty arrays with a null correctLine — never manufacture feedback or a score.${criteriaPromptBlock(criteria)}`;
}

type PracticeScorecard = {
  focus: string;
  applied: boolean;
  score: number; // 0-100, clamped
  nextRep: string;
  /** C-ENAB-17: one grade per rubric item the scenario trains; absent when it has none. */
  criteria?: CriterionGrade[];
};

// Parses the focus-anchored scored review. Reuses parseReview for the qualitative half (so the honesty seams stay
// single-source), then layers the scorecard fields. A malformed/starved response → null (route 502s, a retry — never
// a blank scored card). applied:false is a VALID honest outcome, not a parse failure.
export function parsePracticeReview(
  text: string,
  focus: string,
  criteria: Criterion[] = [],
): { review: RoleplayReview; scorecard: PracticeScorecard } | null {
  const review = parseReview(text);
  if (!review) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const rawScore = typeof o.score === "number" ? o.score : Number(o.score);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;
  return {
    review,
    scorecard: {
      focus,
      applied: o.applied === true,
      score,
      nextRep: typeof o.nextRep === "string" ? o.nextRep.trim() : "",
      ...(criteria.length ? { criteria: parseCriteria(o.criteria, criteria) } : {}),
    },
  };
}

// LLM route: longer serverless budget than Vercel's short default (this route awaits a blocking LLM call).
export const maxDuration = 60;

async function handleRoleplay(req: NextRequest) {
  // Each turn + the review is an LLM call; cap per-user so a held Enter can't
  // spin unbounded cost. Mirrors the 27 sibling coach routes (audit F1, A13).
  // 30/min is far above a real typed conversation, so it only blocks abuse.
  const limited = rateLimit(req, {
    id: "coach-sales-roleplay",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  // ONE substitution: the client. A mobile caller's client carries their own
  // JWT, so auth.getUser() and the company lookup below behave exactly as they
  // do for a cookie caller. A web request is unchanged.
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { data: profileRow, error: profileRowErr } = await sb
    .from("profiles")
    .select("company_id, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/roleplay] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  const companyId = (profile?.company_id as string | null) ?? null;
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }

  // An assigned scenario: verify it is THIS rep's, on every turn and at the review, and play and grade it AS THE
  // MANAGER WROTE IT (2026-12-20). The page seeds persona, situation, channel and difficulty from the scenario, but they
  // arrived from the browser and were used as sent — only the focus was taken from the scenario, at the review — so a
  // rep could practice an assigned, pass-marked scenario against an easier buyer than the one assigned.
  const assignment = body.assignmentId
    ? await assignmentForRep(createAdminClient(), companyId, auth.user.id, body.assignmentId)
    : null;
  if (body.assignmentId && !assignment) {
    return NextResponse.json({ error: "That practice isn't assigned to you." }, { status: 404 });
  }
  if (assignment) {
    const sc = assignment.scenario;
    body.focus = sc.focus;
    // Never the browser's persona for an assignment: a scenario with none plays a plain prospect (review 2026-12-20).
    body.persona = sc.persona?.trim() ? sc.persona.trim().slice(0, 200) : "A prospect";
    body.customPrompt = sc.situation?.trim() ? sc.situation.trim().slice(0, 600) : undefined;
    if ((DIFFICULTIES as readonly string[]).includes(sc.difficulty)) body.difficulty = sc.difficulty as (typeof DIFFICULTIES)[number];
    if (sc.channel === "in_person" || sc.channel === "video" || sc.channel === "phone") body.context = sc.channel;
  }

  const corpus = await corpusForPrompt("app/api/coach/sales-session/roleplay", companyId);
  const transcript = transcriptOf(body.messages);

  if (body.phase === "turn") {
    const r = await dissectCoachV5({
      engine: "roleplay",
      companyId,
      systemPrompt: prospectSystem(body, corpus?.content) + CONVERSATION_IS_DATA,
      userMessage: `Conversation so far:\n${transcript || "(the rep is about to open)"}\n\nRespond as the PROSPECT with your next line only.`,
    });
    const reply = parseReply(r.text);
    if (!reply) {
      return NextResponse.json(
        { error: "The prospect didn't respond — try again." },
        { status: 502 }
      );
    }
    // An assigned practice's reply is sealed, so the review can tell the buyer's words are the ones played here.
    if (assignment) return NextResponse.json({ reply, seal: sealReply({ assignmentId: assignment.id, repId: auth.user.id }, body.messages, reply) });
    return NextResponse.json({ reply });
  }

  // phase === "review". A focus-seeded practice gets the scored, focus-anchored review; a plain roleplay gets the
  // original qualitative review (unchanged) — single branch, so the default path is untouched.
  // An assigned scenario was verified above (THIS rep's) and is scored against the scenario's skill.
  // C-ENAB-17: an assigned scenario is also graded item by item on the rubric items it was tagged with (0326). A failed
  // read is a failed review (500), never a review that quietly skips the items.
  // A test run (F17.4) is honoured for MANAGERS only; decided once and used for both the grading and the recording.
  const isTestRun = !!body.testRun && !!(await requireSalesCoachManager(req));
  // An assigned attempt counts toward the assignment (attempted / passed) and tells the manager, so it must be a real
  // practice played here: an exchange from each side, every prospect line sealed (review 2026-12-20). Checked before the
  // billed grading call.
  // 0557: one practice is graded once per assignment — the AI grader varies, so resending a finished practice until it
  // passed would record a pass without practicing again. Checked before the billed call; before 0557 is applied the
  // column is missing and the check stands down rather than blocking every attempt.
  let fingerprint: string | null = null;
  if (assignment) {
    const why = unsealedReason({ assignmentId: assignment.id, repId: auth.user.id }, body.messages);
    if (why) return NextResponse.json({ error: why }, { status: 409 });
    fingerprint = practiceFingerprint(body.messages);
    const { data: seen, error: seenErr } = await createAdminClient().from("training_attempts").select("id").eq("company_id", companyId).eq("assignment_id", assignment.id).eq("transcript_sha", fingerprint).limit(1);
    if (seenErr && !isMissingColumnError(seenErr, "transcript_sha")) {
      console.error(`[roleplay] attempt check failed assignment=${assignment.id}: ${seenErr.message}`);
      return NextResponse.json({ error: "Couldn't check this practice. Try again." }, { status: 500 });
    }
    if (seenErr) fingerprint = null;
    else if ((seen ?? []).length > 0) return NextResponse.json({ error: "This practice was already scored. Start it again for a new attempt.", already: true }, { status: 409 });
  }
  const criteriaScenarioId = assignment ? assignment.scenario.id : isTestRun && body.scenarioId ? body.scenarioId : null;
  let criteria: Criterion[] = [];
  if (criteriaScenarioId) {
    try {
      criteria = await scenarioCriteria(createAdminClient(), companyId, criteriaScenarioId);
    } catch (e) {
      console.error(`[roleplay] ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't load this practice's rubric items. Try again." }, { status: 500 });
    }
  }
  if (body.focus) {
    const r = await dissectCoachV5({
      engine: "roleplay",
      companyId,
      systemPrompt: practiceReviewSystem(body, corpus?.content, criteria) + CONVERSATION_IS_DATA,
      userMessage: `Full roleplay transcript:\n${transcript}\n\nReview how the REP applied the skill "${body.focus}".`,
    });
    const scored = parsePracticeReview(r.text, body.focus, criteria);
    if (!scored) {
      return NextResponse.json(
        { error: "Couldn't score this attempt — try again." },
        { status: 502 }
      );
    }
    // Record the attempt for practice analytics (append-only, best-effort, AFTER the response so a serverless freeze
    // can't drop it). The rep sees the trend on their portal; the manager sees per-rep growth over time (§A18).
    const repId = auth.user.id;
    const sc = scored.scorecard;
    // A test run (F17.4) is the manager trying a scenario out: it must not enter their own practice history. Honoured
    // for MANAGERS only — otherwise any rep could send testRun and keep a weak score out of the growth view.
    // An assigned practice records its score only once its attempt is saved (below): two sends of one practice that
    // raced past the fingerprint check both recorded a score, and the rep's trend counted it twice (review 2026-12-21).
    if (!isTestRun && !assignment) {
      // A deal practice (14c review): recorded like any practice — a rep can't keep a weak score out of their history —
      // but under a fixed label, so text from the deal's brief never enters the append-only events log.
      const focus = body.dealRun ? DEAL_RUN_FOCUS : sc.focus;
      after(() =>
        recordPracticeScore({ companyId, repId, focus, applied: sc.applied, score: sc.score }),
      );
    }
    if (assignment) {
      const passed = passedFor(sc.score, assignment.scenario.pass_score, sc.applied);
      after(async () => {
        const admin = createAdminClient();
        const row = {
          company_id: companyId,
          assignment_id: assignment.id,
          rep_id: repId,
          score: Math.max(0, Math.min(100, Math.round(sc.score))),
          applied: sc.applied,
          passed,
        };
        // 0549: the attempt keeps its item grades (grade only). Until 0549 is applied the column is missing, and the
        // attempt is still recorded without them rather than lost.
        const items = criteriaToStore(sc.criteria);
        // 0557: and the practice's fingerprint. A column not yet applied is dropped and the insert retried, never lost.
        const full: Record<string, unknown> = { ...row, ...(items ? { criteria: items } : {}), ...(fingerprint ? { transcript_sha: fingerprint } : {}) };
        let { error } = await admin.from("training_attempts").insert({ ...full, company_id: companyId });
        for (const col of ["transcript_sha", "criteria"]) {
          if (error && col in full && isMissingColumnError(error, col)) {
            delete full[col];
            ({ error } = await admin.from("training_attempts").insert({ ...full, company_id: companyId }));
          }
        }
        // Two sends of one practice that raced past the check: the second is refused by 0557's index and not recorded.
        if (error?.code === "23505") console.warn(`[roleplay] practice already recorded assignment=${assignment.id}`);
        else if (error) console.error(`[roleplay] training attempt not recorded assignment=${assignment.id}: ${error.message}`);
        // Skipped only for the duplicate: an attempt that failed to save for another reason keeps its score in the trend.
        if (error?.code !== "23505" && !isTestRun) await recordPracticeScore({ companyId, repId, focus: sc.focus, applied: sc.applied, score: sc.score });
        if (!error)
          await notifyTrainingAttempted({
            companyId,
            repId,
            managerId: assignment.assignedBy,
            scenarioTitle: assignment.scenario.title,
            score: sc.score,
            passed,
          });
      });
      return NextResponse.json({ review: scored.review, scorecard: scored.scorecard, attempt: { passed, passScore: assignment.scenario.pass_score } });
    }
    return NextResponse.json({ review: scored.review, scorecard: scored.scorecard });
  }

  const r = await dissectCoachV5({
      engine: "roleplay",
    companyId,
    systemPrompt: reviewSystem(body, corpus?.content) + CONVERSATION_IS_DATA,
    userMessage: `Full roleplay transcript:\n${transcript}\n\nReview the REP's performance.`,
  });
  const review = parseReview(r.text);
  if (!review) {
    return NextResponse.json(
      { error: "Couldn't generate the review — try again." },
      { status: 502 }
    );
  }
  return NextResponse.json({ review });
}

/**
 * The route, with the one thing it was missing: somewhere for a throw to land.
 *
 * FOUND 4 SEPTEMBER. Every call from the mobile app came back as a bare 500 with
 * an EMPTY BODY, on a request whose shape matched this route's own schema
 * exactly. An empty body is the worst possible answer: the app's error reader
 * synthesises "HTTP 500" for it, `humanError` rejects that as a status code
 * wearing a sentence's clothes, and the screen falls all the way back to its own
 * guess — which is how a rep on full signal was told to go and find signal.
 *
 * Nothing below `readBody` was inside a try, so any throw from `dissectCoachV5`,
 * the parsers, or `recordPracticeScore` left the framework to answer.
 *
 * USES THE SHARED TAXONOMY rather than a hand-rolled catch (A21): an LlmError
 * keeps its own status and `kind` — and `kind` is exactly what tells a client
 * this 5xx body is a sentence somebody wrote rather than a framework default —
 * while a non-LLM failure is logged server-side and answered with one honest
 * line instead of nothing at all.
 */
export async function POST(req: NextRequest) {
  try {
    return await handleRoleplay(req);
  } catch (err) {
    return llmErrorResponse(err, {
      logTag: "coach/sales-session/roleplay",
      fallbackMessage: "Couldn't run the roleplay right now.",
    });
  }
}
