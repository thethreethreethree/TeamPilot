import { describe, it, expect, vi, beforeEach } from "vitest";
// The run claim (sweep 2026-12-26), held in memory: a key held by a run still going answers 409 `building`.
const claim = vi.hoisted(() => ({ held: new Set<string>(), keys: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      if (claim.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.held.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.held.delete(a.key);
      }
    },
  };
});

/**
 * Review 2026-12-21: the team brief named every rep in the company to any manager, outside their reporting tree,
 * and a team lead's Rebuild replaced the one company-wide cached brief.
 */
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "m1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "manager", company_id: "c1", sales_coach_role: "manager" }, error: null }) }) }) }),
  })),
}));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: () => true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedResult: vi.fn(async () => ({ data: [{ id: "r1" }, { id: "r2" }, { id: "r3" }], error: null })),
}));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn() }));
vi.mock("@/lib/coach/v5/teamTrainingBrief", () => ({
  generateTeamTrainingBrief: vi.fn(async () => ({ ok: true, brief: {}, dissectCount: 5, repCount: 1, periodLabel: "week" })),
  storeTeamBrief: vi.fn(async () => {}),
  getLatestTeamBrief: vi.fn(async () => ({ result: { ok: true }, generatedAt: "x", periodDays: 7 })),
}));

import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { generateTeamTrainingBrief, storeTeamBrief, getLatestTeamBrief } from "@/lib/coach/v5/teamTrainingBrief";
import { GET, POST } from "../route";

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown = {}) => ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("team training brief and the reporting tree", () => {
  it("a manager of part of the company never gets the company-wide cache, and builds from their own reps only", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1"]);
    const g = await (await GET(req())).json();
    expect(g).toEqual({ cached: null, scoped: true });
    expect(getLatestTeamBrief).not.toHaveBeenCalled();
    await POST(req({ period: "week" }));
    expect(generateTeamTrainingBrief).toHaveBeenCalledWith("c1", 7, { repIds: ["r1"] });
    expect(storeTeamBrief).not.toHaveBeenCalled();
  });

  it("a manager who sees everyone keeps the shared brief, and their Rebuild refreshes it", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1", "r2", "r3"]);
    expect((await (await GET(req())).json()).cached).toBeTruthy();
    await POST(req({ period: "day" }));
    expect(generateTeamTrainingBrief).toHaveBeenCalledWith("c1", 1, {});
    expect(storeTeamBrief).toHaveBeenCalled();
  });

  it("a failed tree check is an error, not the whole company", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(null);
    expect((await GET(req())).status).toBe(500);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req({}))).status).toBe(500);
    expect(generateTeamTrainingBrief).not.toHaveBeenCalled();
  });
});

describe("a second build while the first is going (sweep 2026-12-26)", () => {
  it("is a 409 building, and the brief is built once; a manager of part of the company has a key of their own", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1", "r2", "r3"]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    asMock(generateTeamTrainingBrief).mockImplementationOnce(async () => {
      await gate;
      return { ok: true, brief: {}, dissectCount: 5, repCount: 1, periodLabel: "week" };
    });
    const first = POST(req({ period: "week" }));
    await vi.waitFor(() => expect(generateTeamTrainingBrief).toHaveBeenCalledTimes(1));
    const second = await POST(req({ period: "week" }));
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    release();
    expect((await first).status).toBe(200);
    expect(generateTeamTrainingBrief).toHaveBeenCalledTimes(1);
    expect(claim.keys.at(-1)).toBe("team_brief:c1:7:all");
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1"]);
    await POST(req({ period: "day" }));
    expect(claim.keys.at(-1)).toBe("team_brief:c1:1:m1");
  });
});
