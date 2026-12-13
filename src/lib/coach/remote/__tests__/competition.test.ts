import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { COMPETITION_MEASURES, LIMITS, parseCompetition, statusOf, tallyCompetition } from "../competition";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const base = { title: "Sprint", measure: "points", prize: "Lunch", startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-08T00:00:00Z", sideA: { name: "Reds", reps: [A] }, sideB: { name: "Blues", reps: [B] } };
const pitch = (repId: string, total: number, outcome?: "sold" | "no_sale", qualifying = true) => ({
  repId, outcome,
  score: { base: 45, bonus: 0, violations: 0, total, qualifying, notQualifyingReason: null, sectionPoints: { introduction: 0, discovery: 0, consulting: 0, close: 0, transitions: 0, delivery: 0 }, bonusBreakdown: [], violationBreakdown: [] },
  elements: [], rubricVersion: "remote-v1",
});

describe("parseCompetition", () => {
  it("accepts a 1-on-1 with a prize", () => {
    const r = parseCompetition(base);
    expect(r.ok).toBe(true);
  });
  it.each([
    [{ title: "" }, /name/],
    [{ measure: "revenue" }, /counts/],
    [{ endsAt: "2026-11-30T00:00:00Z" }, /after the start/],
    [{ endsAt: "2027-06-01T00:00:00Z" }, /days or fewer/],
    [{ sideB: { name: "Blues", reps: [] } }, /at least one rep/],
    [{ sideB: { name: "Blues", reps: [A] } }, /one side only/],
    [{ sideA: { name: "Reds", reps: ["x"] } }, /Unknown rep/],
    [{ prize: "x".repeat(LIMITS.prize + 1) }, /prize/],
  ])("refuses %j", (over, msg) => {
    const r = parseCompetition({ ...base, ...over });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });
  it("an empty prize is no prize, and duplicate reps on a side count once", () => {
    const r = parseCompetition({ ...base, prize: "  ", sideA: { name: "Reds", reps: [A, A] } });
    expect(r.ok && r.value.prize).toBe(null);
    expect(r.ok && r.value.sideA.reps).toEqual([A]);
  });
});

describe("statusOf", () => {
  const c = { startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-08T00:00:00Z", cancelled: false };
  it("upcoming, live, ended, and cancelled wins over all", () => {
    expect(statusOf(c, Date.parse("2026-11-30T00:00:00Z"))).toBe("upcoming");
    expect(statusOf(c, Date.parse("2026-12-03T00:00:00Z"))).toBe("live");
    expect(statusOf(c, Date.parse("2026-12-08T00:00:00Z"))).toBe("ended");
    expect(statusOf({ ...c, cancelled: true }, Date.parse("2026-12-03T00:00:00Z"))).toBe("cancelled");
  });
});

describe("tallyCompetition", () => {
  it("points come from the Leaderboard's own rule: a non-counting pitch adds nothing", () => {
    const t = tallyCompetition([pitch(A, 60), pitch(A, 30, undefined, false), pitch(B, 50)], { measure: "points", sideA: base.sideA, sideB: base.sideB });
    expect(t.a.total).toBe(60);
    expect(t.b.total).toBe(50);
    expect(t.leader).toBe("a");
    expect(t.by).toBe("total");
  });
  it("sold counts sold calls only; calls counts every scored call", () => {
    const ps = [pitch(A, 60, "sold"), pitch(A, 60, "no_sale"), pitch(B, 60, "sold"), pitch(B, 60, "sold")];
    expect(tallyCompetition(ps, { measure: "sold", sideA: base.sideA, sideB: base.sideB }).leader).toBe("b");
    const calls = tallyCompetition(ps, { measure: "calls", sideA: base.sideA, sideB: base.sideB });
    expect([calls.a.total, calls.b.total, calls.leader]).toEqual([2, 2, "tied"]);
  });
  it("unequal sides compare on the average per rep, so headcount does not win", () => {
    const t = tallyCompetition([pitch(A, 60, "sold"), pitch(B, 60, "sold"), pitch(C, 60, "sold"), pitch(A, 60, "sold")], { measure: "sold", sideA: { name: "Solo", reps: [A] }, sideB: { name: "Pair", reps: [B, C] } });
    expect(t.by).toBe("per_rep");
    expect([t.a.score, t.b.score]).toEqual([2, 1]);
    expect(t.leader).toBe("a");
  });
  it("a rep with no calls shows 0, not missing", () => {
    const t = tallyCompetition([], { measure: "points", sideA: base.sideA, sideB: base.sideB });
    expect(t.a.reps).toEqual([{ repId: A, value: 0 }]);
  });
});

describe("drift guard: the 0498 check constraint", () => {
  const sql = readFileSync("supabase/migrations/0498_remote_competitions.sql", "utf8");
  it("allows exactly the measures the code offers", () => {
    expect(sql).toContain(`measure in (${COMPETITION_MEASURES.map((m) => `'${m}'`).join(", ")})`);
  });
  it("holds the same length and size limits", () => {
    expect(sql).toContain(`char_length(title) between 1 and ${LIMITS.title}`);
    expect(sql).toContain(`char_length(prize) between 1 and ${LIMITS.prize}`);
    expect(sql).toContain(`char_length(side_a_name) between 1 and ${LIMITS.sideName}`);
    expect(sql).toContain(`cardinality(side_a) between 1 and ${LIMITS.sideSize}`);
  });
});
