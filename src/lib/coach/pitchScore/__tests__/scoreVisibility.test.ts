import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REMOTE_RUBRIC_VERSION } from "../rubricRemote";
import { RUBRIC_VERSION } from "../rubric";
import { repSeesOwn, scorecardOf, SCORE_VISIBILITIES, VISIBILITY_BADGE } from "../scoreVisibility";

/**
 * Score visibility (0401; Gong F15.12). Pinned: the database names a scorecard from a rubric version exactly as the code
 * does (rss_scorecard_of mirrors scorecardOf, §2.2 drift guard, both branches); the rep sees their own results only at
 * the two levels that include them; the default carries no badge.
 */
const sql = readFileSync(join(process.cwd(), "supabase/migrations/0401_score_visibility.sql"), "utf8");
describe("score visibility", () => {
  it("rss_scorecard_of names the same scorecard as scorecardOf, for both rubrics", () => {
    const m = sql.match(/rss_scorecard_of[\s\S]*?case when p_version = '([^']+)' then 'remote' else 'door' end/);
    expect(m?.[1]).toBe(REMOTE_RUBRIC_VERSION);
    expect(scorecardOf(REMOTE_RUBRIC_VERSION)).toBe("remote");
    expect(scorecardOf(RUBRIC_VERSION)).toBe("door");
    expect(scorecardOf(null)).toBe("door");
  });
  it("the levels in the database are the levels in the code", () => {
    const m = sql.match(/visibility in \(([^)]+)\)/);
    expect(m?.[1]?.split(",").map((s) => s.trim().replace(/'/g, ""))).toEqual([...SCORE_VISIBILITIES]);
  });
  it("the default branch in SQL is today's rule (the rep, or a manager the tree allows)", () => {
    expect(sql).toMatch(/else p_viewer = p_rep or \(select ok from mgr\)/);
    expect(sql).toMatch(/rss_is_manager\(p_viewer\)\s+and \(not rss_tree_active\(p_company\) or rss_can_view_rep\(p_viewer, p_rep\)\)/);
  });
  it("the rep sees their own results only at 'rep and managers' and 'everyone'; the default has no badge", () => {
    expect(SCORE_VISIBILITIES.filter(repSeesOwn)).toEqual(["rep_and_managers", "everyone"]);
    expect(VISIBILITY_BADGE.rep_and_managers).toBeNull();
    expect(VISIBILITY_BADGE.admins).toBeTruthy();
  });
});
