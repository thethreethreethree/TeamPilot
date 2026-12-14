import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/dashboard/care-stats: a count that could not be read is a 503 the Command Center's banner shows (2026-12-15). */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/care", () => ({ fetchCareCommandStats: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { fetchCareCommandStats } from "@/lib/data/care";
import { GET } from "../route";

const as = (f: unknown) => f as ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  as(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } });
});

describe("care-stats", () => {
  it("401 signed out", async () => {
    as(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
    expect((await GET()).status).toBe(401);
  });
  it("a failed read is a 503, not a 200 with nothing", async () => {
    as(fetchCareCommandStats).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(503);
  });
  it("stats pass through", async () => {
    const stats = { hasActivity: false, openCount: 0, needsGuidanceCount: 0, awaitingFirstReplyCount: 0, dueDurabilityCount: 0 };
    as(fetchCareCommandStats).mockResolvedValue(stats);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stats });
  });
});
