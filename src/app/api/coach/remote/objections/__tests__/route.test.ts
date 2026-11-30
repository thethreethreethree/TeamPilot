import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/objections (Phase 18, 0421). Pins: built from the caller's reads; weakest type first; examples open
 * the call at the moment; a failed read is a 500; "Read recent calls" is managers only and reads only calls not read yet.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1" })) }));
const st = vi.hoisted(() => ({ manager: true, failReads: false, queued: [] as string[] }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null)) }));
vi.mock("@/lib/coach/remote/objectionRead", () => ({ readCallObjections: vi.fn(async (id: string) => (st.queued.push(id), 0)) }));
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
  coaching_transcript_segments_current: [{ session_id: "a", seq: 4, spoken_at: "2026-11-28T10:01:05Z" }],
};
const client = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "neq", "gte", "order", "limit", "not"]) b[m] = () => b;
    b.range = async (f: number) => (t === "call_objection_reads" && st.failReads ? { data: null, error: { message: "boom" } } : { data: f > 0 ? [] : DATA[t] ?? [], error: null });
    b.then = (res: (v: unknown) => unknown) => res({ data: DATA[t] ?? [], error: null });
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET, POST } from "../route";
import { NextRequest } from "next/server";

beforeEach(() => {
  st.manager = true;
  st.failReads = false;
  st.queued = [];
});

describe("objection tracker", () => {
  it("weakest first, with the call and the moment for each miss", async () => {
    const j = await (await GET(new NextRequest("http://x/api/coach/remote/objections?days=30"))).json();
    expect(j).toMatchObject({ available: true, calls: 2, callsRead: 1 });
    expect(j.types.map((t: { type: string }) => t.type)).toEqual(["price", "timing"]);
    expect(j.types[0].examples).toEqual([{ sessionId: "a", seq: 4, t: 65, label: "Acme" }]);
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
});
