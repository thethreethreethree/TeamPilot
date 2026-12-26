import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /l/<token>/open (C-DEAL-69, 0603; review round 51): the collateral page's Continue. Pinned: a token that is not
 * one never reaches the database; a press from another site is refused without counting; a known token counts one open
 * and goes to the library's https link with nothing cached and no referrer; an unknown token, or anything that is not
 * an https link, gets a plain "does not lead anywhere"; a failed or thrown lookup says to try again.
 */
const st = vi.hoisted(() => ({ data: null as unknown, error: null as null | { message: string }, throws: false, calls: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
// 0606 (C-ENG-04): the agents on a counted open run after the reply. after() keeps the work here; a test runs it once
// the reply is in hand (settle), so anything done before the reply would show (cross-exam round 53).
const fired = vi.hoisted(() => ({ tokens: [] as string[], pending: [] as Array<() => unknown> }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fired.pending.push(fn) }));
const settle = async () => {
  const todo = fired.pending.splice(0);
  for (const fn of todo) await fn();
};
vi.mock("@/lib/coach/remote/engage/agents", () => ({ fireCollateralOpened: vi.fn(async (_c: unknown, t: string) => void fired.tokens.push(t)) }));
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
  fired.tokens = [];
  fired.pending = [];
});

describe("POST /l/<token>/open", () => {
  it("a press from the page counts one open and goes on to the library link, uncached, with no referrer", async () => {
    st.data = { url: "https://files.example.com/deck.pdf", counted: true };
    const r = await press(TOKEN);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(st.calls).toEqual([["record_collateral_open_counted", { p_token: TOKEN }]]);
    // 0606/0607: the collateral-opened agents run for this link, after the reply and only because this press counted.
    expect(fired.tokens).toEqual([]);
    expect(fired.pending).toHaveLength(1);
    await settle();
    expect(fired.tokens).toEqual([TOKEN]);
  });

  it("a press that counted nothing goes on and asks no agents to run (0607, cross-exam round 53)", async () => {
    st.data = { url: "https://files.example.com/deck.pdf", counted: false };
    const r = await press(TOKEN);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
    st.data = { url: "https://files.example.com/deck.pdf" };
    expect((await press(TOKEN)).status).toBe(303);
    st.data = { url: "https://files.example.com/deck.pdf", counted: "true" };
    expect((await press(TOKEN)).status).toBe(303);
    await settle();
    expect(fired.tokens).toEqual([]);
  });

  it("an answer in the old shape, a bare link, leads nowhere rather than being guessed at", async () => {
    st.data = "https://files.example.com/deck.pdf";
    expect((await press(TOKEN)).status).toBe(404);
  });

  it("a press from another site is refused and counts nothing", async () => {
    st.data = { url: "https://files.example.com/deck.pdf", counted: true };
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
    st.data = { url: "https://files.example.com/deck.pdf", counted: true };
    const r = await press(TOKEN, { origin: "null", host: "elostate.com", "sec-fetch-site": "same-origin" });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://files.example.com/deck.pdf");
  });

  it("a browser that sends no Origin from the page itself still goes on", async () => {
    st.data = { url: "https://files.example.com/deck.pdf", counted: true };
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
    st.data = { url: "http://files.example.com/deck.pdf", counted: true };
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

  it("no agents are asked to run when the press goes nowhere, is refused, or the lookup fails (0606)", async () => {
    await press(TOKEN);
    st.data = { url: "http://files.example.com/deck.pdf", counted: true };
    await press(TOKEN);
    await press(TOKEN, { origin: "https://evil.example", host: "elostate.com", "sec-fetch-site": "cross-site" });
    st.error = { message: "down" };
    await press(TOKEN);
    await press("short");
    await settle();
    expect(fired.tokens).toEqual([]);
  });
});
