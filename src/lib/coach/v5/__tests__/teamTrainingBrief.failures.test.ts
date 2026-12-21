import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 2026-11-23: a failed read is not "not enough coaching yet". Before this, a failed profiles or coaching-events read
 * returned `{ reason: "insufficient" }`, which tells a manager to wait for data that already exists.
 */

const answers = vi.hoisted(() => ({ profiles: null as unknown, events: null as unknown }));

vi.mock("server-only", () => ({}));
// No model call from a test: the brief's coach call answers "suppressed" here.
vi.mock("@/lib/claude", () => ({ debriefCoachV5: vi.fn(async () => ({ suppressed: true, reason: "test" })) }));
// The exclusion lists have their own tests; here they answer a meeting review and a hidden call's review.
const excluded = vi.hoisted(() => ({ viewer: "" }));
vi.mock("@/lib/coach/v5/nonSalesSubjects", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/v5/nonSalesSubjects")>()),
  nonSalesSubjects: vi.fn(async () => ["sales_session:meeting-1"]),
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  NO_VIEWER: "no-viewer",
  reviewedHiddenSubjects: vi.fn(async (_a: unknown, _c: string, viewer: string) => {
    excluded.viewer = viewer;
    return ["sales_session:hidden-1"];
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const answer = table === "profiles" ? answers.profiles : answers.events;
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "gte", "order", "limit", "range", "not"]) chain[m] = () => chain;
      chain.then = (res: (v: unknown) => unknown) => res(answer);
      return chain;
    },
  }),
}));

import { generateTeamTrainingBrief } from "../teamTrainingBrief";

const boom = { data: null, error: { message: "boom" } };

beforeEach(() => {
  answers.profiles = { data: [{ id: "rep-1", full_name: "Pat" }], error: null };
  answers.events = { data: [], error: null };
});

describe("generateTeamTrainingBrief for part of the company (review 2026-12-21)", () => {
  const payload = { growth_areas: [{ opportunity: "Ask for the close" }] };
  const reviews = (actor: string) => Array.from({ length: 12 }, () => ({ payload, created_at: new Date().toISOString(), actor }));

  it("leaves out reviews by reps outside the given tree", async () => {
    answers.profiles = { data: [{ id: "rep-1", full_name: "Pat", status: "active" }, { id: "rep-2", full_name: "Sam", status: "active" }], error: null };
    answers.events = { data: reviews("rep-2"), error: null };
    expect(await generateTeamTrainingBrief("co1", 7, { repIds: ["rep-1"] })).toMatchObject({ ok: false, reason: "insufficient", dissectCount: 0 });
  });

  it("leaves out a removed rep", async () => {
    answers.profiles = { data: [{ id: "rep-2", full_name: "Sam", status: "removed" }], error: null };
    answers.events = { data: reviews("rep-2"), error: null };
    expect(await generateTeamTrainingBrief("co1", 7)).toMatchObject({ ok: false, reason: "insufficient", dissectCount: 0 });
  });
});

describe("generateTeamTrainingBrief on a failed read", () => {
  it("still says 'insufficient' for a genuinely quiet period", async () => {
    expect(await generateTeamTrainingBrief("co1", 7)).toMatchObject({ ok: false, reason: "insufficient" });
  });

  it("throws when the team cannot be read", async () => {
    answers.profiles = boom;
    await expect(generateTeamTrainingBrief("co1", 7)).rejects.toThrow(/profiles read failed/);
  });

  it("throws when the coaching events cannot be read", async () => {
    answers.events = boom;
    await expect(generateTeamTrainingBrief("co1", 7)).rejects.toThrow(/coaching events read failed/);
  });
});

/**
 * 2026-12-15: the brief's reads go by company, not by a list of every person (a large company's list passed the URL
 * limit), and door activity covers the brief's own period instead of every day ever recorded.
 */
describe("generateTeamTrainingBrief reads by company and period", () => {
  it("filters events and door activity by company, door activity from the period start, with no id list", async () => {
    const calls: Array<{ table: string; m: string; args: unknown[] }> = [];
    const mod = await import("@/lib/supabase/admin");
    const real = mod.createAdminClient;
    (mod as { createAdminClient: unknown }).createAdminClient = () => ({
      from: (table: string) => {
        const answer = table === "profiles" ? answers.profiles : answers.events;
        const chain: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "gte", "order", "limit", "range", "not"])
          chain[m] = (...args: unknown[]) => (calls.push({ table, m, args }), chain);
        chain.maybeSingle = async () => ({ data: { timezone: "UTC" }, error: null }); // the company's timezone
        chain.then = (res: (v: unknown) => unknown) => res(answer);
        return chain;
      },
    });
    try {
      const payload = { growth_areas: [{ opportunity: "Ask for the close" }], strengths: [{ point: "Warm opener" }] };
      answers.events = { data: Array.from({ length: 12 }, () => ({ payload, created_at: new Date().toISOString(), actor: "rep-1" })), error: null };
      await generateTeamTrainingBrief("co1", 7).catch(() => null);
    } finally {
      (mod as { createAdminClient: unknown }).createAdminClient = real;
    }
    expect(calls.filter((c) => c.m === "in" && (c.args[0] === "actor" || c.args[0] === "rep_id"))).toEqual([]);
    expect(calls).toContainEqual({ table: "events", m: "eq", args: ["company_id", "co1"] });
    // 2026-12-18: the pooled reviews leave out meetings and every hidden or private call, judged for no one.
    expect(excluded.viewer).toBe("no-viewer");
    expect(calls).toContainEqual({ table: "events", m: "not", args: ["subject", "in", '("sales_session:meeting-1","sales_session:hidden-1")'] });
    expect(calls).toContainEqual({ table: "rep_kpi_daily", m: "eq", args: ["company_id", "co1"] });
    const doorFrom = calls.find((c) => c.table === "rep_kpi_daily" && c.m === "gte");
    expect(doorFrom?.args[0]).toBe("local_date");
    expect(Date.now() - Date.parse(String(doorFrom?.args[1]))).toBeLessThan(9 * 86_400_000);
  });
});
