import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/objections (Phase 18, 0421). Pins: built from the caller's reads; weakest type first; examples open
 * the call at the moment; a failed read is a 500; "Read recent calls" is managers only and reads only calls not read yet.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1" })) }));
const st = vi.hoisted(() => ({ manager: true, failReads: false, queued: [] as string[], noTranscript: new Set<string>(), holdRead: null as null | Promise<void> }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/coach/remote/objectionRead", () => ({
  readCallObjections: vi.fn(async (id: string) => {
    st.queued.push(id);
    if (st.holdRead) await st.holdRead;
    return 0;
  }),
}));
// The company's Read recent calls claim (sweep 2026-12-26), as a stand-in that holds the key until the run after the
// answer gives it back, as once_claims does.
const claims = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>(), released: 0 }));
vi.mock("@/lib/api/claimRunPastAnswer", async () => {
  const { NextResponse } = await import("next/server");
  return {
    claimRunPastAnswer: async (a: { key: string }) => {
      claims.keys.push(a.key);
      if (claims.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claims.live.add(a.key);
      return {
        release: async () => {
          claims.released++;
          claims.live.delete(a.key);
        },
      };
    },
  };
});
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
const DATA: Record<string, unknown[]> = {
  coaching_sessions: [
    { id: "a", agent_id: "r1", started_at: "2026-11-28T10:00:00Z", audio_started_at: null, client_label: "Acme" },
    { id: "b", agent_id: "r1", started_at: "2026-11-27T10:00:00Z", audio_started_at: null, client_label: "Beta" },
  ],
  call_objection_reads: [{ id: 1, session_id: "a", transcript_version: 1, status: "read" }],
  call_objections: [
    { id: 1, session_id: "a", rep_id: "r1", transcript_version: 1, category: "price", seq: 4, handled: false },
    { id: 2, session_id: "a", rep_id: "r1", transcript_version: 1, category: "timing", seq: 6, handled: true },
  ],
  coaching_transcript_segments_current: [
    { session_id: "a", seq: 4, spoken_at: "2026-11-28T10:01:05Z", text: "  It's   just too expensive for us right now. " },
    { session_id: "a", seq: 6, spoken_at: null, text: "Can we wait until March?" },
    { session_id: "b", seq: 4, spoken_at: null, text: "another call's line four" },
  ],
};
const segReads: Array<{ eq: Record<string, unknown>; in: Record<string, unknown[]> }> = [];
const client = {
  // rss_calls_with_transcript (0560): the asked ids that have a current transcript line.
  rpc: async (_fn: string, a: { p_ids: string[] }) => ({ data: a.p_ids.filter((id) => !st.noTranscript.has(id)), error: null }),
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    const eq: Record<string, unknown> = {};
    const ins: Record<string, unknown[]> = {};
    for (const m of ["select", "neq", "gte", "order", "limit", "not"]) b[m] = () => b;
    b.eq = (k: string, v: unknown) => ((eq[k] = v), b);
    b.in = (k: string, v: unknown[]) => ((ins[k] = v), b);
    b.range = async (f: number) => (t === "call_objection_reads" && st.failReads ? { data: null, error: { message: "boom" } } : { data: f > 0 ? [] : DATA[t] ?? [], error: null });
    // The lines read honours its filters, so a read that crossed calls with line numbers would show it.
    b.then = (res: (v: unknown) => unknown) => {
      if (t !== "coaching_transcript_segments_current") return res({ data: DATA[t] ?? [], error: null });
      segReads.push({ eq: { ...eq }, in: { ...ins } });
      const rows = (DATA[t] as Array<{ session_id: string; seq: number }>).filter(
        (r) => (!("session_id" in eq) || r.session_id === eq.session_id) && (!ins.session_id || ins.session_id.includes(r.session_id)) && (!ins.seq || ins.seq.includes(r.seq)),
      );
      return res({ data: rows, error: null });
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET, POST } from "../route";
import { NextRequest } from "next/server";

beforeEach(() => {
  segReads.length = 0;
  st.manager = true;
  st.failReads = false;
  st.noTranscript = new Set();
  st.queued = [];
  st.holdRead = null;
  claims.keys = [];
  claims.live.clear();
  claims.released = 0;
});

describe("objection tracker", () => {
  it("weakest first, with the call and the moment for each miss", async () => {
    const j = await (await GET(new NextRequest("http://x/api/coach/remote/objections?days=30"))).json();
    expect(j).toMatchObject({ available: true, calls: 2, callsRead: 1 });
    expect(j.types.map((t: { type: string }) => t.type)).toEqual(["price", "timing"]);
    expect(j.types[0].examples).toEqual([{ sessionId: "a", seq: 4, t: 65, label: "Acme" }]);
  });
  it("each objection carries what the customer said, handled or not, and its missed count (Coaching mode edits 2026-12-20)", async () => {
    const j = await (await GET(new NextRequest("http://x/api/coach/remote/objections?days=30"))).json();
    const [price, timing] = j.types;
    expect(price).toMatchObject({ raised: 1, handled: 0, missed: 1 });
    expect(price.said).toEqual([{ sessionId: "a", seq: 4, handled: false, t: 65, label: "Acme", text: "It's just too expensive for us right now." }]);
    expect(timing).toMatchObject({ raised: 1, handled: 1, missed: 0 });
    expect(timing.said).toEqual([{ sessionId: "a", seq: 6, handled: true, t: null, label: "Acme", text: "Can we wait until March?" }]);
    // one read per call, for that call's own lines — never another call's line four
    expect(segReads).toEqual([{ eq: { session_id: "a" }, in: { seq: [4, 6] } }]);
  });
  it("a failed read is a 500", async () => {
    st.failReads = true;
    expect((await GET(new NextRequest("http://x/api/coach/remote/objections"))).status).toBe(500);
  });
  it("Read recent calls: managers only; only calls not read yet", async () => {
    const post = () => POST(new NextRequest("http://x/api/coach/remote/objections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read_recent" }) }));
    const j = await (await post()).json();
    expect(j.queued).toBe(1);
    expect(st.queued).toEqual(["b"]);
    st.manager = false;
    expect((await post()).status).toBe(403);
  });
  it("a call with no transcript is not queued or counted, so the button stops announcing reads it can't do (review 2026-12-20)", async () => {
    st.queued = [];
    st.noTranscript = new Set(["b"]);
    const post = () => POST(new NextRequest("http://x/api/coach/remote/objections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read_recent" }) }));
    expect(await (await post()).json()).toMatchObject({ queued: 0, remaining: 0, reading: 0 });
    expect(st.queued).toEqual([]);
  });
});

describe("Read recent calls — one run per company at a time, on any server (sweep 2026-12-26)", () => {
  const post = () => POST(new NextRequest("http://x/api/coach/remote/objections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read_recent" }) }));
  it("a second press while the first run's reads are still going is a 409 building, and no call is read twice", async () => {
    let let_go: () => void = () => {};
    st.holdRead = new Promise<void>((res) => (let_go = res));
    expect((await post()).status).toBe(200);
    expect(st.queued).toEqual(["b"]);
    const second = await post();
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    expect(st.queued).toEqual(["b"]);
    expect(claims.released).toBe(0);
    let_go();
    await vi.waitFor(() => expect(claims.released).toBe(1));
    expect(claims.keys).toEqual(["objections_recent:co1", "objections_recent:co1"]);
  });
  it("the claim is given back once the reads have settled, so the next press runs", async () => {
    expect((await post()).status).toBe(200);
    await vi.waitFor(() => expect(claims.released).toBe(1));
    expect((await post()).status).toBe(200);
  });
});
