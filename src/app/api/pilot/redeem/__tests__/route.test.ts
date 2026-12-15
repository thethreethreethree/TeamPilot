import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/pilot/redeem — redeems a single-use pilot code, creating a company + attaching the caller
 * as admin (via the SECURITY DEFINER redeem_pilot_code RPC, whose single-use race-safety is enforced
 * in SQL). Previously untested at the route layer. Pins: the sign-in gate (401), the required
 * code + company-name validation (400), the RPC error surfaced as a friendly 422 (the RPC raises
 * human-readable messages like "already been used"), and the success shape (companyId + module +
 * landing).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));

import { createClient } from "@/lib/supabase/server";
import { POST } from "../route";

function fakeSb(o: { user?: { id: string } | null; rpcData?: unknown; rpcErr?: unknown }) {
  return {
    auth: { getUser: async () => ({ data: { user: o.user === undefined ? { id: "u1" } : o.user } }) },
    rpc: async () => ({ data: o.rpcData ?? null, error: o.rpcErr ?? null }),
  };
}
const mock = (sb: unknown) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(sb);
const req = (body: unknown) =>
  ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("POST /api/pilot/redeem", () => {
  it("401 when not signed in (must sign up before redeeming)", async () => {
    mock(fakeSb({ user: null }));
    expect((await POST(req({ code: "ABC", companyName: "Acme" }))).status).toBe(401);
  });

  it("400 when the access code is missing/blank", async () => {
    mock(fakeSb({}));
    expect((await POST(req({ companyName: "Acme" }))).status).toBe(400);
    expect((await POST(req({ code: "   ", companyName: "Acme" }))).status).toBe(400);
  });

  it("400 for a body of null (it threw an unhandled 500 before)", async () => {
    expect((await POST(req(null))).status).toBe(400);
  });

  it("400 when the company name is missing/blank", async () => {
    mock(fakeSb({}));
    expect((await POST(req({ code: "ABC" }))).status).toBe(400);
  });

  it("422 surfacing the RPC's friendly message (e.g. code already used)", async () => {
    mock(fakeSb({ rpcErr: { code: "P0001", message: "This access code has already been used" } }));
    const res = await POST(req({ code: "ABC", companyName: "Acme" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/already been used/i);
  });

  it("a database failure is a plain 500 — its text never reaches the visitor (review 2026-12-14)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mock(fakeSb({ rpcErr: { code: "57014", message: "canceling statement due to statement timeout on relation pilot_codes" } }));
    const res = await POST(req({ code: "ABC", companyName: "Acme" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/pilot_codes|statement/);
    errSpy.mockRestore();
  });

  it("200 with { companyId, module, landing } on a successful redemption", async () => {
    mock(fakeSb({ rpcData: { company_id: "co-1", module: "care" } }));
    const res = await POST(req({ code: "ABC", companyName: "Acme", fullName: "Jane" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.companyId).toBe("co-1");
    expect(body.module).toBe("care");
    expect(typeof body.landing).toBe("string");
  });
});

describe("POST /api/pilot/redeem — names have the settings page's bounds (2026-12-15)", () => {
  it("400 for a company name or a full name over 200 characters, without redeeming", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    mock({ ...fakeSb({}), rpc });
    expect((await POST(req({ code: "ABC", companyName: "x".repeat(201) }))).status).toBe(400);
    expect((await POST(req({ code: "ABC", companyName: "Acme", fullName: "y".repeat(201) }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});

