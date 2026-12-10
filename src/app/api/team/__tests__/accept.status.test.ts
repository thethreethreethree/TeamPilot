import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// GET /api/team/accept?code= — the invite page checks a link before asking anyone to sign up (2026-12-10).
const state = vi.hoisted(() => ({ row: null as unknown, error: null as unknown, codes: [] as unknown[] }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const b: Record<string, unknown> = {};
    b.from = () => b;
    b.select = () => b;
    b.eq = (_k: string, v: unknown) => { state.codes.push(v); return b; };
    b.maybeSingle = async () => ({ data: state.row, error: state.error });
    return b;
  },
}));

import { GET } from "../accept/route";

const get = (code?: string) =>
  GET(new NextRequest(`https://elostate.com/api/team/accept${code === undefined ? "" : `?code=${encodeURIComponent(code)}`}`));

beforeEach(() => { state.row = null; state.error = null; state.codes = []; });

describe("GET /api/team/accept — invitation status", () => {
  it("a usable link returns valid and the invited email", async () => {
    state.row = { email: "rep@example.com", accepted_at: null, revoked_at: null, expires_at: "2999-01-01T00:00:00Z" };
    const res = await get("abc");
    expect(await res.json()).toEqual({ status: "valid", email: "rep@example.com" });
    expect(state.codes).toEqual(["abc"]);
  });

  it("an expired link returns expired and no email", async () => {
    state.row = { email: "rep@example.com", accepted_at: null, revoked_at: null, expires_at: "2000-01-01T00:00:00Z" };
    expect(await (await get("abc")).json()).toEqual({ status: "expired" });
  });

  it("a used link returns accepted and no email", async () => {
    state.row = { email: "rep@example.com", accepted_at: "2026-01-01T00:00:00Z", revoked_at: null, expires_at: "2999-01-01T00:00:00Z" };
    expect(await (await get("abc")).json()).toEqual({ status: "accepted" });
  });

  it("an unknown or missing code returns not_found without a lookup for an empty code", async () => {
    expect(await (await get("nope")).json()).toEqual({ status: "not_found" });
    expect(await (await get()).json()).toEqual({ status: "not_found" });
    expect(state.codes).toEqual(["nope"]);
  });

  it("a failed read is a 500, not 'not found'", async () => {
    state.error = { message: "down" };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("abc");
    expect(res.status).toBe(500);
    err.mockRestore();
  });
});
