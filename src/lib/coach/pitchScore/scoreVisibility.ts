import type { SupabaseClient } from "@supabase/supabase-js";
import { REMOTE_RUBRIC, rubricByVersion } from "@/lib/coach/pitchScore/rubricRegistry";

/**
 * Score visibility per scorecard (RSS plan Phase 11, 0401; Gong F15.12). A company admin sets who sees a scorecard's
 * results. The DECISION lives in the database (rss_score_visible): the score tables' row policies call it, and a server
 * read (service role) asks rss_visible_pitch_ids for its viewer — this file never re-derives who may see (§2.2). It
 * holds the names, the labels, and the one place a scorecard is named from a rubric version (mirrored in SQL by
 * rss_scorecard_of; a drift test pins both).
 */
export const SCORE_VISIBILITIES = ["rep_and_managers", "everyone", "managers", "admins"] as const;
export type ScoreVisibility = (typeof SCORE_VISIBILITIES)[number];
export const DEFAULT_VISIBILITY: ScoreVisibility = "rep_and_managers";
export const SCORECARDS = ["door", "remote"] as const;
export type Scorecard = (typeof SCORECARDS)[number];

export const SCORECARD_LABEL: Record<Scorecard, string> = { door: "In-person pitch", remote: "Phone & video call" };
export const VISIBILITY_LABEL: Record<ScoreVisibility, string> = {
  rep_and_managers: "The scored rep and their managers",
  everyone: "Everyone in the company",
  managers: "Managers only (not the scored rep)",
  admins: "Company admins only",
};
/** The badge on a restricted result, for the people who can still see it. Null = not restricted (the default). */
export const VISIBILITY_BADGE: Record<ScoreVisibility, string | null> = {
  rep_and_managers: null,
  everyone: "Visible to everyone in the company",
  managers: "Managers only — the rep doesn't see this score",
  admins: "Company admins only",
};

/** A stored score's scorecard, by its rubric version (rubricByVersion is the source; rss_scorecard_of mirrors it). */
export const scorecardOf = (version: string | null | undefined): Scorecard => (rubricByVersion(version) === REMOTE_RUBRIC ? "remote" : "door");

/** Whether the scored rep sees their own results on a scorecard at this setting. */
export const repSeesOwn = (v: ScoreVisibility) => v === "rep_and_managers" || v === "everyone";

/** A company's setting per scorecard (the latest row; the default where none). Throws on a failed read. */
export async function companyVisibility(db: SupabaseClient, companyId: string): Promise<Record<Scorecard, ScoreVisibility>> {
  const { data, error } = await db.from("score_visibility_settings").select("scorecard, visibility, id").eq("company_id", companyId).order("id", { ascending: false }).limit(200);
  if (error) throw new Error(`score visibility: ${error.message}`);
  const out: Record<Scorecard, ScoreVisibility> = { door: DEFAULT_VISIBILITY, remote: DEFAULT_VISIBILITY };
  const seen = new Set<string>();
  for (const r of (data ?? []) as Array<{ scorecard: Scorecard; visibility: ScoreVisibility }>) {
    if (seen.has(r.scorecard)) continue;
    seen.add(r.scorecard);
    if ((SCORECARDS as readonly string[]).includes(r.scorecard) && (SCORE_VISIBILITIES as readonly string[]).includes(r.visibility)) out[r.scorecard] = r.visibility;
  }
  return out;
}

/** Of these pitches, the ones `viewer` may see — the database's decision (service role). Throws on a failed read. */
export async function visiblePitchIds(admin: SupabaseClient, viewer: string, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const { data, error } = await admin.rpc("rss_visible_pitch_ids", { p_viewer: viewer, p_ids: chunk });
    if (error) throw new Error(`visible pitches: ${error.message}`);
    for (const r of (data ?? []) as Array<string | { rss_visible_pitch_ids: string }>) out.add(typeof r === "string" ? r : String(r.rss_visible_pitch_ids));
  }
  return out;
}

/**
 * Whether a call's scored rep may see its score — asked of the database for the rep (rss_visible_pitch_ids). A message
 * carrying the score (scored, corrected) goes to the rep only when this is true. Null = couldn't tell (the caller sends
 * nothing: a missed alert is better than a score shown to someone its scorecard hides it from).
 */
export async function repMaySeeScore(admin: SupabaseClient, companyId: string, by: { sessionId: string } | { pitchId: string }): Promise<boolean | null> {
  const q = admin.from("pitch_scores").select("id, rep_id").eq("company_id", companyId);
  const { data, error } = await ("pitchId" in by ? q.eq("id", by.pitchId) : q.eq("session_id", by.sessionId)).maybeSingle();
  if (error) return null;
  if (!data) return false;
  try {
    return (await visiblePitchIds(admin, String(data.rep_id), [String(data.id)])).size > 0;
  } catch {
    return null;
  }
}
