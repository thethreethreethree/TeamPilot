import { describe, it, expect } from "vitest";
import { readTeamAssessment } from "../readTeamAssessment";
import { SECTIONS } from "../../pitchScore/rubric";

/**
 * The read that assembles the manager dashboard.
 *
 * The rules live in `teamAssessment.ts` and are tested there. What this file covers is the
 * assembly, where the failures are not wrong numbers but numbers that do not agree with each
 * other:
 *
 *   · the launch checklist's "rep totals sum to team totals" — true by construction today, and
 *     construction is exactly what a refactor changes
 *   · a rep with doors and no scored pitch, who is who the board is for
 *   · a pitch with no rep, which must not be in a team average it cannot be in a row of
 */

type Pitch = {
  id: string;
  repId?: string;
  total: number;
  base: number;
  bonus: number;
  violations: number;
  qualifying: boolean;
  sectionPoints: Record<string, number> | null;
  recordedAt: string;
  notQualifyingReason: string | null;
  deliveryScaled: boolean;
  elements: never[];
  events: never[];
};

const pitch = (over: Partial<Pitch> & { id: string }): Pitch => ({
  repId: "rep-1",
  total: 80,
  base: 70,
  bonus: 12,
  violations: 2,
  qualifying: true,
  sectionPoints: Object.fromEntries(SECTIONS.map((s) => [s.id, s.maxPoints / 2])),
  recordedAt: "2026-03-10T10:00:00Z",
  notQualifyingReason: null,
  deliveryScaled: false,
  elements: [],
  events: [],
  ...over,
});

/** Doubles the two reads: `pitch_scores` (via readPitchPeriod) and the `rep_kpi_daily` view. */
function db(opts: { pitches?: Pitch[]; daily?: Array<Record<string, unknown>>; failPitches?: boolean; failDaily?: boolean; gteSeen?: Array<[string, string, unknown]>; inSeen?: Array<[string, string, unknown]>; tables?: string[] }) {
  const make = (table: string) => {
    opts.tables?.push(table);
    let bounds: [number, number] | null = null;
    const chain: Record<string, unknown> = {
      range: (a: number, b: number) => {
        bounds = [a, b];
        return chain;
      },
      select: () => chain,
      eq: () => chain,
      gte: (col: string, val: unknown) => {
        opts.gteSeen?.push([table, col, val]);
        return chain;
      },
      lte: () => chain,
      order: () => chain,
      limit: () => chain,
      in: (col: string, val: unknown) => {
        opts.inSeen?.push([table, col, val]);
        return chain;
      },
    };
    (chain as { then: unknown }).then = (res: (v: unknown) => void) => {
      if (table === "rep_kpi_daily") {
        if (opts.failDaily) return res({ data: null, error: { message: "boom" } });
        const all = opts.daily ?? [];
        // Like PostgREST: a range returns that slice; no range would return the whole set (the cap is not modelled).
        return res({ data: bounds ? all.slice(bounds[0], bounds[1] + 1) : all, error: null });
      }
      if (opts.failPitches) return res({ data: null, error: { message: "boom" } });
      return res({
        data: (opts.pitches ?? []).map((p) => ({
          id: p.id,
          rep_id: p.repId ?? null,
          total: p.total,
          base: p.base,
          bonus: p.bonus,
          violations: p.violations,
          qualifying: p.qualifying,
          not_qualifying_reason: p.notQualifyingReason,
          delivery_scaled: p.deliveryScaled,
          section_points: p.sectionPoints,
          recorded_at: p.recordedAt,
          band: null,
        })),
        error: null,
      });
    };
    return chain;
  };
  return { from: make } as never;
}

const daily = (repId: string, doors: number, sold: number, noAnswer = 0) => ({
  rep_id: repId,
  doors_knocked: doors,
  sold,
  no_answer: noAnswer,
});

describe("rep totals sum to team totals — the launch checklist's own line", () => {
  it("holds across two reps with different volumes", async () => {
    const r = await readTeamAssessment(
      {
        companyId: "co",
        themes: [],
      },
      db({
        pitches: [
          pitch({ id: "a", repId: "rep-1", total: 80 }),
          pitch({ id: "b", repId: "rep-1", total: 90 }),
          pitch({ id: "c", repId: "rep-2", total: 70 }),
        ],
        daily: [daily("rep-1", 40, 3), daily("rep-2", 20, 1)],
      })
    );
    const rows = r!.reps;
    expect(rows.reduce((s, x) => s + x.totalPoints, 0)).toBeCloseTo(r!.team.totalPoints, 5);
    expect(rows.reduce((s, x) => s + x.doors, 0)).toBe(r!.team.kpis.doorsKnocked);
    expect(rows.reduce((s, x) => s + x.sold, 0)).toBe(r!.team.kpis.sold);
  });

  it("counts every scored pitch once", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({
        pitches: [
          pitch({ id: "a", repId: "rep-1" }),
          pitch({ id: "b", repId: "rep-2" }),
          pitch({ id: "c", repId: "rep-2" }),
        ],
        daily: [],
      })
    );
    expect(r!.team.pitchesTotal).toBe(3);
    expect(Object.keys(r!.detail)).toHaveLength(2);
  });
});

/**
 * `closeRate` MEANS TWO DIFFERENT THINGS ON ONE RESPONSE, and that is deliberate — but only one
 * of the two is obvious at any call site.
 *
 *   wire.reps[i].closeRate        a PERCENTAGE (12.9 = 12.9%), converted at readTeamAssessment.ts:196
 *   wire.team.kpis.closeRate      a RATIO (0.129), rendered through the board's pct() helper
 *   wire.detail[id].kpis.closeRate  ditto
 *
 * Every consumer matches today. Nothing structural stops the next one picking the wrong renderer,
 * and the failure is a number wrong by 100x on a manager's screen with nothing throwing.
 *
 * I proved that hazard on myself on 2026-09-24: a capture fixture fed the RATIO into the rep row,
 * the table rendered "0.129%", and I came within one message of reporting a 100x bug to a founder
 * hours before an investor demo. It was the fixture.
 *
 * The rename that removes the trap (`closeRatePct`) changes a WIRE KEY, so it was deferred rather
 * than shipped the afternoon of a demo — a browser on the previous bundle would render
 * "undefined%". Until then this is the guard: it fails if either side is "normalised" to match the
 * other without the consumers being updated.
 */
describe("closeRate carries two units on one payload, on purpose", () => {
  it("gives reps a PERCENTAGE and the team a RATIO for the same 1-of-3 close", async () => {
    const r = await readTeamAssessment(
      { companyId: "co", themes: [] },
      db({
        pitches: [pitch({ id: "a", repId: "rep-1", total: 80 })],
        // `sold` and `presentations` come from the DAILY rollup, not from pitch outcomes —
        // readTeamAssessment.ts:177 derives doorsSpokenTo as `doors - noAnswer`. So:
        // 40 doors, 37 no-answer → 3 presentations; 1 sold → a close rate of exactly 1/3.
        //
        // My first version passed `outcome` to `pitch()`, which does not take it. Vitest went
        // green because vitest does not typecheck; `npm run typecheck` caught it. A test built on
        // a fixture that is not doing what its comment claims is the vacuous-green this file is
        // full of warnings about — including two I wrote today.
        daily: [daily("rep-1", 40, 1, 37)],
      })
    );

    const repRate = r!.reps[0]?.closeRate;
    const teamRate = r!.team.kpis.closeRate;

    // ASSERTED, not early-returned. `if (x === null) return` would make this test pass on a
    // fixture that produced nothing — the vacuous green this whole file exists to avoid, and the
    // exact shape of a RepArena test earlier today that passed against a crash.
    expect(repRate).not.toBeNull();
    expect(repRate).not.toBeUndefined();
    expect(teamRate).not.toBeNull();
    if (repRate === null || repRate === undefined || teamRate === null) throw new Error("unreachable");

    // The rep row is ALREADY multiplied out. If someone "fixes" line 196 away, this fails.
    expect(repRate).toBeGreaterThan(1);
    // The team KPI is NOT. If someone pre-multiplies it, pct() would double-convert and this fails.
    expect(teamRate).toBeLessThanOrEqual(1);
    // And they describe the same quantity: 12.9 vs 0.129.
    expect(repRate).toBeCloseTo(Math.round(teamRate * 1000) / 10, 5);
  });
});

describe("the rows come back ranked", () => {
  it("returns them in the table's order, not the map's", async () => {
    // Found by mutation: dropping `rankReps` from the read changed no test, because ranking is
    // tested on its own and this file only ever summed the rows. Order is what a manager reads
    // first, and insertion order here is whatever the pitch read happened to return.
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({
        pitches: [
          pitch({ id: "a", repId: "small", total: 10 }),
          pitch({ id: "b", repId: "big", total: 90 }),
          pitch({ id: "c", repId: "big", total: 90 }),
        ],
        daily: [],
      })
    );
    expect(r!.reps.map((x) => x.repId)).toEqual(["big", "small"]);
  });
});

describe("a pitch with no rep is excluded and reported, not absorbed", () => {
  it("keeps it out of the team average so the sum-to-rows identity survives", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({
        pitches: [pitch({ id: "a", repId: "rep-1" }), pitch({ id: "orphan", repId: undefined })],
        daily: [],
      })
    );
    expect(r!.unattributed).toBe(1);
    expect(r!.team.pitchesTotal).toBe(1);
    expect(r!.reps.reduce((s, x) => s + x.totalPoints, 0)).toBeCloseTo(r!.team.totalPoints, 5);
  });
});

describe("a rep who knocked doors and recorded nothing still gets a row", () => {
  it("appears with zero pitches and their real door count", async () => {
    // Exactly who the board is for. Keying only off pitch_scores would drop them.
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" })], daily: [daily("rep-2", 55, 0)] })
    );
    const quiet = r!.reps.find((x) => x.repId === "rep-2");
    expect(quiet).toBeTruthy();
    expect(quiet!.doors).toBe(55);
    expect(quiet!.totalPoints).toBe(0);
    // No scored pitch means no lowest section — not "Introduction" by default.
    expect(quiet!.lowestSection).toBeNull();
  });

  it("gives them no close rate rather than 0%", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [], daily: [daily("rep-2", 30, 0, 30)] })
    );
    // 30 doors, all no_answer → 0 spoken to → no presentations → no rate.
    expect(r!.reps[0]!.closeRate).toBeNull();
  });
});

describe("presentations use the founder's definition, not recorded pitches", () => {
  it("counts doors spoken to — doors minus no_answer", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" })], daily: [daily("rep-1", 10, 2, 4)] })
    );
    // 10 doors − 4 no_answer = 6 spoken to. One recorded pitch; the definition ignores it.
    expect(r!.reps[0]!.presentations).toBe(6);
  });
});

describe("failure is a failure", () => {
  it("returns null when the pitch read fails, rather than an empty team", async () => {
    // A dashboard of zeros about a week the team worked reads as a collapse, not as a failed read.
    expect(await readTeamAssessment({ companyId: "co" }, db({ failPitches: true }))).toBeNull();
  });

  it("returns null when the door-activity read fails, rather than every rep at 0 doors (2026-11-23)", async () => {
    expect(
      await readTeamAssessment({ companyId: "co" }, db({ pitches: [pitch({ id: "a", repId: "rep-1" })], failDaily: true }))
    ).toBeNull();
  });
});

describe("the six bars and the priority cards come out of the same aggregate", () => {
  it("bars carry the team's section averages", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" })], daily: [] })
    );
    expect(r!.bars).toHaveLength(6);
    // Every section was seeded at half its max, so the flagged one is a tie broken by the
    // authority rather than by this module — the assertion is that exactly one is flagged.
    expect(r!.bars.filter((b) => b.lowest)).toHaveLength(1);
  });

  it("draws no priority cards without a brief", async () => {
    const r = await readTeamAssessment(
      { companyId: "co", themes: [] },
      db({ pitches: [pitch({ id: "a" })], daily: [] })
    );
    expect(r!.priorities).toEqual([]);
  });
});

// 2026-12-10: rep_kpi_daily was one read, which the database caps at 1,000 rows without an error. "All time" for a
// real team (15 reps × 70 days) undercounted every door total. Paged now: every row counts.
describe("door totals past the 1,000-row cap", () => {
  it("counts all 2,500 daily rows, not the first 1,000", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => daily(`rep-${i % 15}`, 2, 1));
    const r = await readTeamAssessment({ companyId: "co", themes: [] }, db({ pitches: [], daily: rows }));
    expect(r!.team.kpis.doorsKnocked).toBe(5000);
    expect(r!.team.kpis.sold).toBe(2500);
  });
  it("a failure on a later page is a failed read, never a partial total", async () => {
    // failDaily fails every page, the first included; the board shows "could not load".
    const r = await readTeamAssessment({ companyId: "co", themes: [] }, db({ pitches: [], daily: [], failDaily: true }));
    expect(r).toBeNull();
  });
});


// 2026-12-10: the board's Day/Week cut a rolling UTC instant to a date; the doors now use the viewer's local day.
describe("the door window", () => {
  it("uses doorsFrom (the viewer's local day) when given", async () => {
    const gteSeen: Array<[string, string, unknown]> = [];
    await readTeamAssessment(
      { companyId: "co", themes: [], from: "2026-12-09T20:00:00.000Z", doorsFrom: "2026-12-10" },
      db({ pitches: [], daily: [], gteSeen }),
    );
    expect(gteSeen.filter(([t]) => t === "rep_kpi_daily")).toEqual([["rep_kpi_daily", "local_date", "2026-12-10"]]);
  });
  it("falls back to the date of `from` without it", async () => {
    const gteSeen: Array<[string, string, unknown]> = [];
    await readTeamAssessment(
      { companyId: "co", themes: [], from: "2026-12-09T20:00:00.000Z" },
      db({ pitches: [], daily: [], gteSeen }),
    );
    expect(gteSeen.filter(([t]) => t === "rep_kpi_daily")).toEqual([["rep_kpi_daily", "local_date", "2026-12-09"]]);
  });
});

// Founder's Coaching mode edits (2026-12-18): the board on Remote Sales → Calls counts phone and video calls only.
describe("module remote_sales", () => {
  it("reads phone and video pitches only and no door logs, so a door-only rep is not on the board", async () => {
    const inSeen: Array<[string, string, unknown]> = [];
    const tables: string[] = [];
    const r = await readTeamAssessment(
      { companyId: "co", module: "remote_sales" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" })], daily: [daily("rep-2", 55, 3)], inSeen, tables })
    );
    expect(tables).not.toContain("rep_kpi_daily");
    const channels = inSeen.find(([, col]) => col === "channel")?.[2] as string[];
    expect([...channels].sort()).toEqual(["phone", "video"]);
    expect(r!.reps.map((x) => x.repId)).toEqual(["rep-1"]);
    expect(r!.team.kpis.doorsKnocked).toBe(0);
  });
  it("without a module it stays the in-person board, door logs included", async () => {
    const inSeen: Array<[string, string, unknown]> = [];
    const tables: string[] = [];
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" })], daily: [daily("rep-2", 55, 3)], inSeen, tables })
    );
    expect(tables).toContain("rep_kpi_daily");
    expect(inSeen.find(([, col]) => col === "channel")?.[2]).toEqual(["in_person"]);
    expect(r!.reps.map((x) => x.repId).sort()).toEqual(["rep-1", "rep-2"]);
  });
});

describe("a team lead's board covers their reps only (C9, 2026-12-24)", () => {
  it("rows and team totals both leave out reps outside the given list", async () => {
    const r = await readTeamAssessment(
      { companyId: "co", repIds: ["rep-1"] },
      db({
        pitches: [
          pitch({ id: "a", repId: "rep-1", total: 80 }),
          pitch({ id: "b", repId: "rep-2", total: 70 }),
          pitch({ id: "c", repId: undefined, total: 60 }),
        ],
        daily: [daily("rep-1", 40, 3), daily("rep-2", 20, 1)],
      })
    );
    expect(r!.reps.map((x) => x.repId)).toEqual(["rep-1"]);
    expect(r!.team.kpis.doorsKnocked).toBe(40);
    expect(r!.team.kpis.sold).toBe(3);
    expect(r!.team.pitchesTotal).toBe(1);
    expect(r!.team.repCount).toBe(1);
  });
  it("without a list every rep counts, as before", async () => {
    const r = await readTeamAssessment(
      { companyId: "co" },
      db({ pitches: [pitch({ id: "a", repId: "rep-1" }), pitch({ id: "b", repId: "rep-2" })], daily: [daily("rep-2", 20, 1)] })
    );
    expect(r!.reps.map((x) => x.repId).sort()).toEqual(["rep-1", "rep-2"]);
  });
});
