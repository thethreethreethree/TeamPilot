import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * AI price entry (review 2026-12-17): vendor admins only, the gate runs before any read or write, the price is
 * stamped with who entered it, and a second price for the same model, unit and date is a clear 409.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/crm/vendorAuth", () => ({ requireVendorAdmin: vi.fn() }));
const inserts: unknown[] = [];
let insertError: { code?: string; message: string } | null = null;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: () => ({
      insert: async (row: unknown) => {
        inserts.push(row);
        return { error: insertError };
      },
      select: () => ({ order: async () => ({ data: [{ model: "m" }], error: null }) }),
    }),
  })),
}));

import { GET, POST } from "@/app/api/admin/ai-cost/prices/route";
import { requireVendorAdmin } from "@/lib/crm/vendorAuth";
import { createAdminClient } from "@/lib/supabase/admin";

const good = { provider: "anthropic", model: "claude-x", unit: "input_token", usdPerUnit: 0.000003, effectiveFrom: "2026-12-01" };
const req = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  inserts.length = 0;
  insertError = null;
  vi.mocked(requireVendorAdmin).mockResolvedValue({ userId: "u1" } as never);
});

describe("AI prices", () => {
  it("a non-vendor is refused before the admin client is made", async () => {
    vi.mocked(requireVendorAdmin).mockResolvedValue(NextResponse.json({ error: "Forbidden." }, { status: 403 }) as never);
    expect((await GET()).status).toBe(403);
    expect((await POST(req(good))).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("saves the price stamped with who entered it", async () => {
    const res = await POST(req(good));
    expect(res.status).toBe(201);
    expect(inserts).toEqual([{ provider: "anthropic", model: "claude-x", unit: "input_token", usd_per_unit: 0.000003, effective_from: "2026-12-01", entered_by: "u1" }]);
  });

  it("refuses a negative price, an unknown unit and a bad date before writing", async () => {
    for (const bad of [{ usdPerUnit: -1 }, { unit: "image" }, { effectiveFrom: "2026-13-01" }]) {
      expect((await POST(req({ ...good, ...bad }))).status).toBe(400);
    }
    expect(inserts).toEqual([]);
  });

  it("a duplicate is a 409 that says to use a later date", async () => {
    insertError = { code: "23505", message: "dup" };
    const res = await POST(req(good));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/later date/);
  });

  it("another failure is a 500", async () => {
    insertError = { message: "down" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req(good))).status).toBe(500);
    spy.mockRestore();
  });

  it("a vendor admin reads the price list", async () => {
    expect(await (await GET()).json()).toEqual({ prices: [{ model: "m" }] });
  });
});
