import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 75 (0a73d87f5), kept as the fix's tests. Findings: each test FAILED on 0a73d87f5.
 *  1. A message switched off in the middle of an OPEN play: every later call counts as a miss, though the message could
 *     not hear it (no switched-off tracker is scanned). salesPlays.ts's own ONE COUNTING RULE says a call one message
 *     can't hear is never a miss.
 *  2. "A finished play keeps its results" — not when one of its calls is re-transcribed after the switch-off: the new
 *     version is scanned by live trackers only, so the switched-off message has no hit on the current version.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })) }));
const ad = vi.hoisted(() => ({ inputs: null as unknown }));
vi.mock("@/lib/coach/remote/adoptionRead", () => ({ readAdoptionInputs: vi.fn(async () => ad.inputs) }));

const PID = "6b000000-0000-4000-8000-000000000001";
const T1 = "6a000000-0000-4000-8000-000000000001";
const T2 = "6a000000-0000-4000-8000-000000000002";
const db = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, rpc: [] as unknown[] }));
function chain(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "range", "limit"]) q[m] = () => q;
  const result = () => ({ data: db.tables[table] ?? [], error: null });
  q.maybeSingle = async () => ({ data: (result().data as unknown[])[0] ?? null, error: null });
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return q;
}
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (t: string) => chain(t), rpc: async () => ({ data: db.rpc, error: null }) }) }));

import { GET } from "../route";
const req = () => new Request("http://t/x") as never;
const P = { params: Promise.resolve({ pid: PID }) };
// 0621 (the fix): a switched-off tracker carries when it went off.
const tracker = (id: string, name: string, active = true, deactivated_at: string | null = null) => ({ id, name, created_at: "2026-12-01T00:00:00Z", live_at: null, deactivated_at, starts_on: null, ends_on: null, channels: null, stages: null, kind: "keyword", active, draft: false });

beforeEach(() => {
  db.rpc = [];
  db.tables = {
    sales_plays: [{ id: PID, name: "Budget first", why: null, tracker_ids: [T1, T2], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z" }],
    sales_play_stops: [],
    keyword_trackers: [tracker(T1, "Ask for the budget"), tracker(T2, "Name the next step")],
    remote_prospect_calls: [],
    remote_prospects_current: [],
    profiles: [],
  };
});

describe("round 75: a message switched off while the play is open", () => {
  it("calls after the switch-off are not misses: the switched-off message never listened to them", async () => {
    // Before the switch-off (5 Jan): 2 calls, both messages said. T2 switched off on 6 Jan. After (7-8 Jan): 3 calls,
    // T1 said on each; T2 can't be heard (trackerScan reads keyword_trackers_live only).
    const at = (d: string) => `2027-01-0${d}T10:00:00Z`;
    const calls = [["a", "5"], ["b", "5"], ["c", "7"], ["d", "7"], ["e", "8"]].map(([s, d]) => ({ sessionId: s, repId: "rep1", startedAt: at(d!), version: 1 }));
    ad.inputs = {
      sessionsInWindow: 5,
      calls,
      hitsByTracker: new Map([[T1, calls.map((c) => ({ sessionId: c.sessionId, version: 1 }))], [T2, [{ sessionId: "a", version: 1 }, { sessionId: "b", version: 1 }]]]),
      smartUnread: new Set(),
    };
    db.tables.keyword_trackers = [tracker(T1, "Ask for the budget"), tracker(T2, "Name the next step", false, "2027-01-06T10:00:00Z")];
    const j = await (await GET(req(), P)).json();
    // The rep ran the play on every call the play could hear in full. 0a73d87f5 answers calls 5, ran 2, rate 0.4:
    // the rep's rate sinks by the day for a switch-off no rep controls.
    expect(j.rate).toBe(1);
  });
});

describe("round 75: a finished play whose call is re-transcribed after a switch-off", () => {
  it("keeps the call as run (the switched-off message was said on the version it heard)", async () => {
    db.tables.sales_plays = [{ ...(db.tables.sales_plays![0] as object), ends_on: "2027-01-07" }];
    // T2 was switched off before its moment was kept (no deactivated_at): no scan reads it on a new version, so its
    // version-1 hit stands. One with the moment kept is re-read on the new version and judged there (review round 76).
    db.tables.keyword_trackers = [tracker(T1, "Ask for the budget"), tracker(T2, "Name the next step", false, null)];
    // Call "a" was heard in full on version 1 during the play. In February it was repaired (version 2): live T1 was
    // scanned again and hit; switched-off T2 was not scanned at all.
    ad.inputs = {
      sessionsInWindow: 1,
      calls: [{ sessionId: "a", repId: "rep1", startedAt: "2027-01-05T10:00:00Z", version: 2 }],
      hitsByTracker: new Map([[T1, [{ sessionId: "a", version: 1 }, { sessionId: "a", version: 2 }]], [T2, [{ sessionId: "a", version: 1 }]]]),
      smartUnread: new Set(),
    };
    const j = await (await GET(req(), P)).json();
    // 0a73d87f5: calls 1, ran 0 — the finished play loses a run it had.
    expect(j.ran).toBe(1);
  });
});
