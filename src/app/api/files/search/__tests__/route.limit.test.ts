import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** The search limit stays between 1 and 25 (review 2026-12-14): a negative one reached .limit() and failed with a 500. */

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "c1" })) }));
const limits: number[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.is = () => chain;
      chain.order = () => chain;
      chain.ilike = () => chain;
      chain.limit = (n: number) => {
        limits.push(n);
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return chain;
    },
  })),
}));

import { GET } from "../route";

const get = (limit: string) => GET(new NextRequest(`http://localhost/api/files/search?q=x&limit=${encodeURIComponent(limit)}`));

beforeEach(() => {
  limits.length = 0;
});

describe("files search limit", () => {
  it.each([
    ["-5", 1],
    ["0", 10],
    ["3", 3],
    ["500", 25],
    ["abc", 10],
  ])("limit=%s is sent as %i", async (raw, want) => {
    expect((await get(raw)).status).toBe(200);
    expect(limits).toEqual([want]);
  });
});
