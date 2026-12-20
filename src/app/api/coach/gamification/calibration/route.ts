import { rubricScoresOf } from "@/lib/coach/kpi/compute";
import { NextRequest, NextResponse } from "next/server";
import { hiddenFrom, hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { z } from "zod";
import type { ScoreCategory } from "@/lib/coach/v5/summaryTypes";
import {
  computeCalibration,
  JUDGED_DIMENSIONS,
  type CalibrationPair,
  type DimScores,
  type JudgedDimension,
} from "@/lib/coach/gamification/calibration";
import { treeAllowsRepChecked, treeFilterRepsChecked } from "@/lib/api/treeAccess";

/**
 * Gamification Phase 6 — the calibration tool (manager-only).
 *   GET  → the calibration REPORT so far (human vs model agreement per dimension) + the NEXT transcript to score.
 *          The transcript is ANONYMIZED (no rep name) — a manager calibrates the SCORER, never sees "rep X scored
 *          low" (preserves the A18 privacy model). The model's scores are withheld until after the blind submit.
 *   POST → store this manager's blind scores for a session, then REVEAL the model's judged scores for comparison.
 * Service-role throughout (it reads rep-private after_pitch scores for the comparison), gated by a manager check.
 */

/** Pull the model's judged 0-10 dimension scores out of an after_pitch payload. */
function modelScores(payload: unknown): DimScores {
  const scores = rubricScoresOf(payload) as ScoreCategory[];
  const out: DimScores = {};
  for (const c of scores) {
    if ((JUDGED_DIMENSIONS as readonly string[]).includes(c.key) && typeof c.score === "number") {
      out[c.key as JudgedDimension] = c.score;
    }
  }
  return out;
}

// The manager predicate used to be RE-DERIVED here as `ctx.isAdmin || sales_coach_role === "admin"`.
// It agreed with the authority (isSalesCoachManager, extracted and unit-tested in skillAccess.ts so
// that "a future weakening fails CI, not just review") — right up until the authority gained a term
// this copy did not. That is the §2.2 drift shape exactly: two copies of one condition, both green,
// one quietly wrong. Replaced 2026-09-21 with the shared helper, which fetches and then lets the
// authority decide.

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "gamification-calibration-get", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });

  const admin = createAdminClient();
  // 1) Sessions in the company that HAVE model scores (an after_pitch) — the calibration pool.
  // Newest first, page by page, each page narrowed to this manager's tree and hides BEFORE it counts (2026-11-26): an
  // unordered company-wide 500 could leave a manager's own team out. Stops at POOL_TARGET kept or SCAN_PAGES read (a
  // large company is a bounded scan, not a 500), and every read's failure is a 500 — never an empty pool.
  // 0337: a call a company phrase hid from this manager never enters the pool. The database's verdict.
  let hidden: Set<string>;
  try {
    hidden = await hiddenInCompanyFrom(admin, mgr.companyId, mgr.userId);
  } catch (e) {
    console.error(`[calibration] hidden check failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load calibration." }, { status: 500 });
  }
  const POOL_TARGET = 500;
  const SCAN_PAGE = 500;
  const SCAN_PAGES = 10;
  const failed = (what: string, msg: string) => {
    console.error(`[calibration] ${what} failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load calibration." }, { status: 500 });
  };
  const modelBySession = new Map<string, DimScores>();
  const agentBySession = new Map<string, string>();
  const treeVerdict = new Map<string, boolean>();
  for (let page = 0; page < SCAN_PAGES && modelBySession.size < POOL_TARGET; page += 1) {
    const { data: aps, error: apErr } = await admin
      .from("after_pitch_summaries")
      .select("session_id, payload, id, created_at")
      .eq("company_id", mgr.companyId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(page * SCAN_PAGE, page * SCAN_PAGE + SCAN_PAGE - 1);
    if (apErr) return failed("pool read", apErr.message);
    const rows = (aps ?? []) as Array<{ session_id: string; payload: unknown }>;
    const ids = [...new Set(rows.map((a) => String(a.session_id)))].filter((id) => !agentBySession.has(id));
    for (let i = 0; i < ids.length; i += 150) {
      const { data: ss, error: sErr } = await admin.from("coaching_sessions").select("id, agent_id").eq("company_id", mgr.companyId).in("id", ids.slice(i, i + 150));
      if (sErr) return failed("pool sessions", sErr.message);
      for (const x of (ss ?? []) as Array<{ id: string; agent_id: string }>) agentBySession.set(String(x.id), String(x.agent_id));
    }
    const unknown = [...new Set(ids.map((id) => agentBySession.get(id)).filter((x): x is string => !!x))].filter((a) => !treeVerdict.has(a));
    if (unknown.length) {
      const allowed = await treeFilterRepsChecked(req, unknown);
      if (allowed === null) return failed("tree check", "rss_tree_filter");
      const ok = new Set(allowed);
      for (const a of unknown) treeVerdict.set(a, ok.has(a));
    }
    for (const a of rows) {
      const sid = String(a.session_id);
      const agent = agentBySession.get(sid);
      if (!agent || !treeVerdict.get(agent) || hidden.has(sid) || modelBySession.has(sid)) continue;
      const m = modelScores(a.payload);
      if (Object.keys(m).length > 0) modelBySession.set(sid, m);
      if (modelBySession.size >= POOL_TARGET) break;
    }
    if (rows.length < SCAN_PAGE) break;
  }

  // 2) This manager's blind scores so far.
  const { data: cal, error: calErr } = await admin
    .from("gamification_calibration")
    .select("session_id, scores")
    .eq("company_id", mgr.companyId)
    .eq("scorer_id", mgr.userId);
  // A failed read is not an empty list (review 2026-12-14): it showed real records as none.
  if (calErr) throw new Error(`[coach/gamification/calibration] read failed: ${calErr.message}`);
  const humanBySession = new Map<string, DimScores>();
  for (const c of cal ?? []) humanBySession.set(String(c.session_id), (c.scores ?? {}) as DimScores);

  // 3) The report — pairs where this manager has scored AND the model has.
  const pairs: CalibrationPair[] = [];
  for (const [sessionId, human] of humanBySession) {
    const model = modelBySession.get(sessionId);
    if (model) pairs.push({ sessionId, human, model });
  }
  const report = computeCalibration(pairs);

  // 4) The NEXT transcript to score — a pooled session this manager hasn't scored, with a persisted transcript.
  let next: { sessionId: string; transcript: string } | null = null;
  for (const sessionId of modelBySession.keys()) {
    if (humanBySession.has(sessionId)) continue;
    // Paged, and a failed read is a failure (review 2026-12-14): one read stopped at 1000 lines, so a long call was
    // handed to the manager cut short to score, and a failed read skipped the call as if it had no transcript.
    const { data: segs, error: segsErr } = await fetchAllPagedResult<{ speaker: string; text: string; seq: number }>(
      (from, to) =>
        admin
          .from("coaching_transcript_segments_current")
          .select("speaker, text, seq, id")
          .eq("session_id", sessionId)
          .order("seq", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      { label: "calibration transcript" },
    );
    if (segsErr) {
      console.error(`[calibration] transcript read failed session=${sessionId}: ${segsErr.message}`);
      return NextResponse.json({ error: "Couldn't load the next call to score. Try again." }, { status: 500 });
    }
    if (segs && segs.length >= 4) {
      // ANONYMIZED: speaker role only (agent/customer), never the rep's name.
      const transcript = segs
        .map((s) => `${s.speaker === "agent" ? "REP" : s.speaker === "customer" ? "PROSPECT" : "?"}: ${String(s.text).replace(/\s+/g, " ").trim()}`)
        .join("\n");
      next = { sessionId, transcript };
      break;
    }
  }

  return NextResponse.json({ report, scored: humanBySession.size, pool: modelBySession.size, next });
}

const SubmitBody = z.object({
  sessionId: z.string().uuid(),
  scores: z.object({
    opener: z.number().int().min(0).max(10),
    objection: z.number().int().min(0).max(10),
    tone: z.number().int().min(0).max(10),
    close: z.number().int().min(0).max(10),
    next_step: z.number().int().min(0).max(10),
  }),
});

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "gamification-calibration-post", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const body = await readBody(req, SubmitBody);
  if (body instanceof NextResponse) return body;

  const admin = createAdminClient();

  /**
   * TENANCY FIRST, BEFORE ANY WRITE.
   *
   * `sessionId` arrives in the body and this route runs on the service role, which bypasses RLS.
   * The reveal below used to read `after_pitch_summaries` by session id ALONE — so a manager at one
   * company who posted another company's session id got that company's model scores back, and left
   * a calibration row tagged to their own company pointing at a pitch they cannot see.
   *
   * The pool GET offers is built from this company's summaries only (see the `.eq("company_id")`
   * above), so a session with no summary IN THIS COMPANY was never a legitimate target. 404, not
   * 403: a foreign session id must not be confirmable as existing.
   */
  const { data: ap, error: apReadErr } = await admin
    .from("after_pitch_summaries")
    .select("payload")
    .eq("company_id", mgr.companyId)
    .eq("session_id", body.sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (apReadErr) throw new Error(`[coach/gamification/calibration] read failed: ${apReadErr.message}`);
  if (!ap) return NextResponse.json({ error: "Session not found." }, { status: 404 });

  // Reporting tree (RSS Phase 0 step 8): only a session of a rep this manager may see.
  const { data: sess, error: sessErr } = await admin
    .from("coaching_sessions")
    .select("agent_id")
    .eq("company_id", mgr.companyId)
    .eq("id", body.sessionId)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (sessErr) throw new Error(`[coach/gamification/calibration] read failed: ${sessErr.message}`);
  // A failed tree check is not "not on your team" (review 2026-12-14): the checked form, and a 503 to retry.
  const inTree = sess ? await treeAllowsRepChecked(req, String(sess.agent_id)) : false;
  if (inTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  if (!sess || !inTree) {
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }
  // 0337: scoring a call a company phrase hid from this manager would reveal its model scores — 404, as for a
  // session they may not see. The database's verdict; a failed check is a 500, nothing written.
  const hid = await hiddenFrom(admin, [body.sessionId], mgr.userId).then((h) => h.has(body.sessionId), () => null);
  if (hid === null) return NextResponse.json({ error: "Couldn't check this call. Try again." }, { status: 500 });
  if (hid) return NextResponse.json({ error: "Session not found." }, { status: 404 });

  // Store the blind score (idempotent per manager+session via the unique index).
  const { error } = await admin
    .from("gamification_calibration")
    .upsert(
      { company_id: mgr.companyId, session_id: body.sessionId, scorer_id: mgr.userId, scores: body.scores },
      { onConflict: "scorer_id,session_id", ignoreDuplicates: true },
    );
  if (error) {
    // eslint-disable-next-line no-console
    console.error("[gamification-calibration] submit error:", error.message);
    return NextResponse.json({ error: "Couldn't save your score." }, { status: 500 });
  }

  // REVEAL: the model's judged scores for this session (read above, company-scoped), so the
  // manager sees the comparison.
  return NextResponse.json({ ok: true, model: modelScores(ap?.payload), human: body.scores });
}
