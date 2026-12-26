import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * cx54 F1: the open route calls only 0607's record_collateral_open_counted. Where 0607 is not applied yet (code deployed
 * before db:apply, or a rollback of the migration), PostgREST answers PGRST202 and EVERY buyer's Continue on every
 * collateral link becomes a 503 "could not be opened just now" — the working 0603/0605 feature breaks, not just the new
 * agent trigger. The project's rule (migration-coupled code keeps a guarded fallback; src/lib/api/treeAccess.ts
 * MISSING_FUNCTION = PGRST202/42883) says the press should fall back to 0605's record_collateral_open (which counts the
 * open and returns the link) and simply not run the agents. This test fails today: the answer is 503.
 */
const st = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, code: "PGRST202", oldFails: false, fired: 0 }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => void (st.fired += 1) }));
vi.mock("@/lib/coach/remote/engage/agents", () => ({ fireCollateralOpened: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    rpc: vi.fn(async (fn: string, args: unknown) => {
      st.calls.push([fn, args]);
      if (fn === "record_collateral_open_counted") return { data: null, error: { code: st.code, message: "Could not find the function public.record_collateral_open_counted(p_token) in the schema cache" } };
      if (fn === "record_collateral_open") return st.oldFails ? { data: null, error: { code: "57014", message: "timeout" } } : { data: "https://files.example.com/deck.pdf", error: null };
      return { data: null, error: { message: "unexpected" } };
    }),
  })),
}));
import { NextRequest } from "next/server";
import { POST } from "@/app/l/[token]/open/route";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
beforeEach(() => {
  st.calls = [];
  st.code = "PGRST202";
  st.oldFails = false;
  st.fired = 0;
});
const press = () =>
  POST(
    new NextRequest(`https://elostate.com/l/${TOKEN}/open`, { method: "POST", headers: { origin: "https://elostate.com", host: "elostate.com", "sec-fetch-site": "same-origin" } }),
    { params: Promise.resolve({ token: TOKEN }) },
  );

describe("POST /l/<token>/open before 0607 is applied (cx54)", () => {
  it("still counts the open through 0605's function and sends the buyer on", async () => {
    const r = await POST(
      new NextRequest(`https://elostate.com/l/${TOKEN}/open`, { method: "POST", headers: { origin: "https://elostate.com", host: "elostate.com", "sec-fetch-site": "same-origin" } }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
    expect(st.calls.map((c) => c[0])).toEqual(["record_collateral_open_counted", "record_collateral_open"]);
    // Whether this press counted is unknown, so no agent runs (review round 54).
    expect(st.fired).toBe(0);
  });

  it("does the same for Postgres's own missing-function code 42883", async () => {
    st.code = "42883";
    const r = await press();
    expect(r.status).toBe(303);
    expect(st.fired).toBe(0);
  });

  it("any other error is a 503 and never tries the old function; a failed old function is a 503 too", async () => {
    st.code = "57014";
    expect((await press()).status).toBe(503);
    expect(st.calls.map((c) => c[0])).toEqual(["record_collateral_open_counted"]);
    st.calls = [];
    st.code = "PGRST202";
    st.oldFails = true;
    expect((await press()).status).toBe(503);
  });
});
