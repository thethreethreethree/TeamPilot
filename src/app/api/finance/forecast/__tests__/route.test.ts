import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * finance/forecast must not leak the raw Postgres/RPC error to the client (CWE-209). The forecast RPC error
 * (`fc.error.message`) is a raw backend string — table/relation names on schema drift — and was previously
 * returned to the caller with a misleading 403. This locks: an RPC error yields a GENERIC 500 with no raw
 * string, and the unauth path still 401s. Found by the whole-app raw-error-field sweep (build xi).
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET } from "@/app/api/finance/forecast/route";
import { createClient } from "@/lib/supabase/server";

const req = () => ({ url: "http://localhost/api/finance/forecast?days=90" }) as never;

function fakeSb(opts: { user: boolean; fcError?: { message: string } | null; commitError?: { message: string } | null }) {
  return {
    auth: {
      getUser: async () => ({ data: { user: opts.user ? { id: "user-1" } : null } }),
    },
    rpc: async () => ({ data: opts.fcError ? null : [], error: opts.fcError ?? null }),
    from: () => ({
      select: () => ({
        maybeSingle: async () => ({ data: null }),
        order: () => ({ limit: async () => ({ data: opts.commitError ? null : [], error: opts.commitError ?? null }) }),
      }),
    }),
  };
}

beforeEach(() => vi.clearAllMocks());

describe("GET /api/finance/forecast — CWE-209", () => {
  it("401 when unauthenticated", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb({ user: false }) as never);
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it("returns a GENERIC 500 (not the raw RPC error, not a 403) when the forecast RPC errors", async () => {
    const secret = "relation \"fin_cash_forecast\" does not exist";
    vi.mocked(createClient).mockResolvedValue(
      fakeSb({ user: true, fcError: { message: secret } }) as never
    );
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).not.toContain("fin_cash_forecast");
    expect(body.error).not.toContain("relation");
    expect(body.error).toBe(
      "Couldn't compute the forecast right now — please try again in a moment."
    );
  });

  it("a failed commitments read is a 500, not a forecast with nothing committed (review 2026-12-14)", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb({ user: true, commitError: { message: "boom" } }) as never);
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toContain("boom");
  });

  it("answers 200 when every read succeeds", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb({ user: true }) as never);
    const res = await GET(req());
    expect(res.status).toBe(200);
  });
});

describe("GET /api/finance/forecast — what the page can't show (review 2026-12-15)", () => {
  const sb = (gapError: boolean, rows: number) => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
    rpc: async () => ({ data: [], error: null }),
    from: () => ({
      select: () => ({
        maybeSingle: async () => (gapError ? { data: null, error: { message: "boom" } } : { data: { gap: 0 }, error: null }),
        order: () => ({ limit: async (n: number) => ({ data: Array.from({ length: Math.min(rows, n) }, (_, i) => ({ amount: i })), error: null }) }),
      }),
    }),
  });

  it("a failed gap read is said as gapFailed, not only a null the page reads as nothing", async () => {
    vi.mocked(createClient).mockResolvedValue(sb(true, 3) as never);
    const body = await (await GET(req())).json();
    expect(body.gap).toBeNull();
    expect(body.gapFailed).toBe(true);
    expect(body.commitmentsCapped).toBe(false);
  });

  it("more than 200 commitments: 200 are listed and the cap is said", async () => {
    vi.mocked(createClient).mockResolvedValue(sb(false, 250) as never);
    const body = await (await GET(req())).json();
    expect(body.commitments).toHaveLength(200);
    expect(body.commitmentsCapped).toBe(true);
    expect(body.gapFailed).toBe(false);
  });
});
