import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /l/<token>/open (C-DEAL-69, 0603; review round 51): the collateral page's Continue. Pinned: a token that is not
 * one never reaches the database; a press from another site is refused without counting; a known token counts one open
 * and goes to the library's https link with nothing cached and no referrer; an unknown token, or anything that is not
 * an https link, gets a plain "does not lead anywhere"; a failed or thrown lookup says to try again.
 */
const st = vi.hoisted(() => ({ data: null as unknown, error: null as null | { message: string }, throws: false, calls: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    if (st.throws) throw new Error("down");
    return { rpc: vi.fn(async (fn: string, args: unknown) => (st.calls.push([fn, args]), { data: st.data, error: st.error })) };
  }),
}));

import { NextRequest } from "next/server";
import { POST } from "../route";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
const press = (t: string, headers: Record<string, string> = { origin: "https://elostate.com", host: "elostate.com", "sec-fetch-site": "same-origin" }) =>
  POST(new NextRequest(`https://elostate.com/l/${t}/open`, { method: "POST", headers }), { params: Promise.resolve({ token: t }) });

beforeEach(() => {
  st.data = null;
  st.error = null;
  st.throws = false;
  st.calls = [];
});

describe("POST /l/<token>/open", () => {
  it("a press from the page counts one open and goes on to the library link, uncached, with no referrer", async () => {
    st.data = "https://files.example.com/deck.pdf";
    const r = await press(TOKEN);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(st.calls).toEqual([["record_collateral_open", { p_token: TOKEN }]]);
  });

  it("a press from another site is refused and counts nothing", async () => {
    st.data = "https://files.example.com/deck.pdf";
    for (const h of <Array<Record<string, string>>>[
      { origin: "https://evil.example.com", host: "elostate.com" },
      { origin: "https://elostate.com", host: "elostate.com", "sec-fetch-site": "cross-site" },
      { origin: "not a url", host: "elostate.com" },
      // "Origin: null" without the browser saying it came from this same origin (review round 52).
      { origin: "null", host: "elostate.com", "sec-fetch-site": "cross-site" },
      { origin: "null", host: "elostate.com", "sec-fetch-site": "same-site" },
      { origin: "null", host: "elostate.com" },
      { origin: "https://elostate.com", host: "elostate.com", "sec-fetch-site": "same-site" },
    ]) {
      const r = await press(TOKEN, h);
      expect(r.status).toBe(403);
      expect(await r.text()).toBe("Open this link from the page it came with.");
    }
    expect(st.calls).toEqual([]);
  });

  it("what a real browser sends from the page goes on: Origin null when the page's policy hides it, with sec-fetch-site same-origin (review round 52)", async () => {
    st.data = "https://files.example.com/deck.pdf";
    const r = await press(TOKEN, { origin: "null", host: "elostate.com", "sec-fetch-site": "same-origin" });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
  });

  it("a browser that sends no Origin from the page itself still goes on", async () => {
    st.data = "https://files.example.com/deck.pdf";
    expect((await press(TOKEN, { host: "elostate.com" })).status).toBe(303);
  });

  it("a token that is not one never reaches the database", async () => {
    for (const t of ["short", `${TOKEN}x`, "AbCdEfGhIjKlMnOpQrStUvWxYz012-_!"]) {
      const r = await press(t);
      expect(r.status).toBe(404);
      expect(await r.text()).toMatch(/^This link does not lead anywhere\./);
    }
    expect(st.calls).toEqual([]);
  });

  it("an unknown token or a stored link that is not https leads nowhere; a failed lookup says to try again", async () => {
    st.data = null;
    expect((await press(TOKEN)).status).toBe(404);
    st.data = "http://files.example.com/deck.pdf";
    expect((await press(TOKEN)).status).toBe(404);
    st.data = null;
    st.error = { message: "down" };
    const r = await press(TOKEN);
    expect(r.status).toBe(503);
    expect(await r.text()).toBe("This link could not be opened just now. Try it again in a minute.");
    st.error = null;
    st.throws = true;
    expect((await press(TOKEN)).status).toBe(503);
  });

  it("the link is never followed on a GET: the route has no GET", async () => {
    const mod = await import("../route");
    expect("GET" in mod).toBe(false);
  });
});
