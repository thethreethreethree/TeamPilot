import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: vi.fn(() => ({})) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/coach/remote/searchTrend", () => ({ searchTrend: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "Asia/Manila", workweekStart: 0 })) }));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { searchTrend } from "@/lib/coach/remote/searchTrend";
import { GET } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const get = (qs: string) => GET(new Request(`http://x/api/coach/remote/search/trend?${qs}`) as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asMock(resolveApiAuth).mockResolvedValue({ userId: "u1", companyId: "co1" });
  asMock(searchTrend).mockResolvedValue([{ week: "2026-12-07", calls: 2, matched: 1, share: 0.5 }]);
});

describe("GET /api/coach/remote/search/trend (C-CI-90)", () => {
  it("returns the weeks for the words, speaker and window asked", async () => {
    const res = await get("q=price&saidBy=rep&weeks=8");
    expect(res.status).toBe(200);
    expect((await res.json()).weeks).toHaveLength(1);
    expect(asMock(searchTrend).mock.calls[0]?.[1]).toMatchObject({ q: "price", saidBy: "rep", weeks: 8, timeZone: "Asia/Manila", weekStart: 0 });
  });
  it("refuses no words, a bad speaker or window, and a signed-out caller", async () => {
    expect((await get("q=")).status).toBe(400);
    expect((await get("q=price&saidBy=boss")).status).toBe(400);
    expect((await get("q=price&weeks=2")).status).toBe(400);
    expect((await get("q=price&weeks=52")).status).toBe(400);
    asMock(resolveApiAuth).mockResolvedValue(null);
    expect((await get("q=price")).status).toBe(401);
    expect(asMock(searchTrend)).not.toHaveBeenCalled();
  });
  it("a window too big to read whole is a 413 with a way out; any other failure is a 500", async () => {
    asMock(searchTrend).mockRejectedValueOnce(new Error("trend calls exceeded 20000 rows — refusing"));
    const big = await get("q=price");
    expect(big.status).toBe(413);
    expect((await big.json()).error).toMatch(/fewer weeks/);
    asMock(searchTrend).mockRejectedValueOnce(new Error("boom"));
    expect((await get("q=price")).status).toBe(500);
  });
});
