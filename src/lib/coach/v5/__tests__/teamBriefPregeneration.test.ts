import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * runTeamBriefPregeneration — a failed lookup is not an empty week.
 *
 * The company lookup decides which companies get a brief at all. It used to be caught into
 * `[]`, so a transient database error produced zero companies, zero briefs, and a cheerful
 * `{ ok: true, companies: 0, generated: 0 }` from the cron — indistinguishable from a
 * genuinely quiet week, which is a real and expected state. The weekly brief could stop for
 * every company on the platform and the only symptom would be a success response with two
 * zeroes in it.
 *
 * These pin the distinction. The empty fallback is KEPT — one bad query must not throw away
 * a whole run — but the run now says which zero it is.
 */

// Every builder call returns the chain; awaiting it gives no rows. Company filters are recorded, so a test can see
// which companies a run actually worked on.
const seen = vi.hoisted(() => ({ companies: [] as string[] }));
vi.mock("@/lib/supabase/admin", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "gte", "in", "order", "limit", "range", "insert"]) chain[m] = () => chain;
  chain.eq = (col: string, val: string) => {
    if (col === "company_id") seen.companies.push(val);
    return chain;
  };
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { createAdminClient: () => chain };
});
// The team's people are read paged (2026-12-15): the page is still built, so its company filter is recorded.
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPaged: vi.fn(),
  fetchAllPagedIn: vi.fn(),
  fetchAllPagedResult: vi.fn(async (make: (from: number, to: number) => unknown) => (await make(0, 999), { data: [], error: null })),
}));

import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { runTeamBriefPregeneration } from "../teamTrainingBrief";

const mk = <T,>(fn: T) => fn as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("runTeamBriefPregeneration", () => {
  it("says the lookup FAILED, so a total outage cannot read as a quiet week", async () => {
    mk(fetchAllPaged).mockRejectedValue(new Error("connection reset"));
    const r = await runTeamBriefPregeneration();
    expect(r.lookupFailed).toBe(true);
    expect(r.companies).toBe(0);
    expect(r.generated).toBe(0);
  });

  it("a genuinely quiet week reports zero WITHOUT claiming a failure", async () => {
    // No company had coaching activity in the window. Real, expected, and not a problem —
    // flagging it would be the false alarm that teaches everyone to ignore the flag.
    mk(fetchAllPaged).mockResolvedValue([]);
    const r = await runTeamBriefPregeneration();
    expect(r.lookupFailed).toBeUndefined();
    expect(r.companies).toBe(0);
  });

  it("keeps the empty fallback — one bad query does not throw the run away", async () => {
    // The failure is REPORTED, not raised. A throw here would 500 the cron before any of
    // its other work, and the point is to say what happened, not to add a second failure.
    mk(fetchAllPaged).mockRejectedValue(new Error("boom"));
    await expect(runTeamBriefPregeneration()).resolves.toBeDefined();
  });

  it("counts distinct companies and honours the cap", async () => {
    mk(fetchAllPaged).mockResolvedValue([
      { company_id: "a" },
      { company_id: "a" },
      { company_id: "b" },
      { company_id: "c" },
    ]);
    const r = await runTeamBriefPregeneration(2);
    expect(r.companies).toBe(2); // deduped to 3, capped to 2
    expect(r.lookupFailed).toBeUndefined();
  });

  // Review 2026-12-14: the cap always took the same first companies; the rest were never briefed.
  it("rotates past the cap — unbriefed companies first, then the stalest", async () => {
    mk(fetchAllPaged).mockResolvedValue([{ company_id: "a" }, { company_id: "b" }, { company_id: "c" }]);
    mk(fetchAllPagedIn).mockResolvedValue([
      { id: "1", company_id: "a", created_at: "2026-12-13T05:00:00Z" },
      { id: "2", company_id: "b", created_at: "2026-12-10T05:00:00Z" },
    ]);
    seen.companies.length = 0;
    const r = await runTeamBriefPregeneration(2);
    // c has no brief, b's is older than a's: c then b; a waits for the next run.
    expect([...new Set(seen.companies)]).toEqual(["c", "b"]);
    expect(r.companies).toBe(2);
    expect(r.failed).toBe(0); // too little signal is an honest "insufficient", not a failure
    expect(r.bounded).toBe(true);
  });

  // 2026-12-24: a rerun (a manual run, a retry) built every company's brief again, a paid call each, for the same days.
  it("skips a company briefed in the last 20 hours and says how many; an older brief is built again", async () => {
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    mk(fetchAllPaged).mockResolvedValue([{ company_id: "a" }, { company_id: "b" }, { company_id: "c" }]);
    mk(fetchAllPagedIn).mockResolvedValue([
      { id: "1", company_id: "a", created_at: ago(2) },
      { id: "2", company_id: "b", created_at: ago(30) },
      { id: "3", company_id: "c", created_at: ago(19.5) },
    ]);
    seen.companies.length = 0;
    const r = await runTeamBriefPregeneration(10);
    expect([...new Set(seen.companies)]).toEqual(["b"]);
    expect(r.companies).toBe(1);
    expect(r.skippedRecent).toBe(2);
    expect(r.bounded).toBe(false);
  });

  it("the cap counts only the companies left after the recent ones", async () => {
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    mk(fetchAllPaged).mockResolvedValue([{ company_id: "a" }, { company_id: "b" }, { company_id: "c" }]);
    mk(fetchAllPagedIn).mockResolvedValue([{ id: "1", company_id: "a", created_at: ago(1) }]);
    const r = await runTeamBriefPregeneration(2);
    expect(r.companies).toBe(2);
    expect(r.bounded).toBe(false);
    expect(r.skippedRecent).toBe(1);
  });

  it("an unreadable history briefs everyone, as before", async () => {
    mk(fetchAllPaged).mockResolvedValue([{ company_id: "a" }, { company_id: "b" }]);
    mk(fetchAllPagedIn).mockRejectedValue(new Error("db down"));
    const r = await runTeamBriefPregeneration(10);
    expect(r.companies).toBe(2);
    expect(r.skippedRecent).toBe(0);
  });
});
