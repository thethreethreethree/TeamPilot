import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** Review 2026-12-14: an unknown window silently read as 60 days while the page labelled it as asked. */
const fetchAssetReadout = vi.fn(async (_w: string) => ({ ok: true }));
vi.mock("@/lib/data/assetReadout", () => ({ fetchAssetReadout: (w: string) => fetchAssetReadout(w) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "co1", isAdmin: true })),
}));

import { GET } from "../route";

beforeEach(() => fetchAssetReadout.mockClear());

describe("GET /api/admin/asset-readout window", () => {
  it("accepts a known window and passes it through", async () => {
    const res = await GET(new NextRequest("http://x/api/admin/asset-readout?window=7d"));
    expect(res.status).toBe(200);
    expect(fetchAssetReadout).toHaveBeenCalledWith("7d");
  });
  it("defaults to 30d when no window is given", async () => {
    await GET(new NextRequest("http://x/api/admin/asset-readout"));
    expect(fetchAssetReadout).toHaveBeenCalledWith("30d");
  });
  it("refuses an unknown window with 400 and reads nothing", async () => {
    const res = await GET(new NextRequest("http://x/api/admin/asset-readout?window=90d"));
    expect(res.status).toBe(400);
    expect(fetchAssetReadout).not.toHaveBeenCalled();
  });
});
