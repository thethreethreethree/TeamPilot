import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * playReports.ts (C-AI-48 / C-DASH-23; cross-exam round 75 found these untested): what the reads ask for. A staged message
 * brings each call's deal stage, a smart one its unread calls; a play is read from the later of its launch and its
 * messages going live, to its end; closes are read for lost deals as well as won, every group of 150.
 */
const ad = vi.hoisted(() => ({ args: [] as unknown[][], inputs: null as unknown }));
vi.mock("../adoptionRead", () => ({ readAdoptionInputs: vi.fn(async (...a: unknown[]) => (ad.args.push(a), ad.inputs)) }));
import { playWindows, readPlayReports } from "../playReports";
import type { SalesPlay } from "../salesPlays";

const st = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, rpc: [] as string[][] }));
const db = {
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "range", "limit", "is"]) q[m] = () => q;
    q.then = (r: (v: unknown) => unknown) => r({ data: st.tables[t] ?? [], error: null });
    q.range = async (f: number) => ({ data: f > 0 ? [] : st.tables[t] ?? [], error: null });
    return q;
  },
  rpc: async (_n: string, a: { p_ids: string[] }) => (st.rpc.push(a.p_ids), { data: a.p_ids.map((id) => ({ prospect_id: id, closed_at: "2027-01-09T00:00:00Z" })), error: null }),
} as never;
const T = (id: string, m: Record<string, unknown> = {}) => ({ id, name: id, created_at: "2026-12-01T00:00:00Z", live_at: null, deactivated_at: null, starts_on: null, ends_on: null, channels: null, stages: null, kind: "keyword", active: true, draft: false, ...m });
const play = (p: Partial<SalesPlay> = {}): SalesPlay => ({ id: "p1", name: "P", why: null, trackerIds: ["t1"], repIds: null, startsOn: "2027-01-01", endsOn: null, createdAt: "2027-01-02T00:00:00Z", stoppedAt: null, ...p });
const NOW = Date.parse("2027-01-10T00:00:00Z");

beforeEach(() => {
  ad.args = [];
  st.rpc = [];
  st.tables = { keyword_trackers: [T("t1")], remote_prospect_calls: [], remote_prospects_current: [] };
  ad.inputs = { sessionsInWindow: 0, calls: [], hitsByTracker: new Map(), smartUnread: new Set() };
});

describe("readPlayReports: what it reads", () => {
  it("reads from the launch (after the message went live) to now, with no stage or smart read when none is needed", async () => {
    await readPlayReports(db, "co1", [play()], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect(ad.args).toHaveLength(1);
    const [, ids, since, stages, opts] = ad.args[0]!;
    expect(ids).toEqual(["t1"]);
    expect(since).toBe("2027-01-02T00:00:00.000Z");
    expect(stages).toBeNull();
    expect(opts).toEqual({ smart: false, until: "2027-01-10T00:00:00.000Z" });
  });
  it("a message that went live after the launch moves the start to then", async () => {
    st.tables.keyword_trackers = [T("t1", { live_at: "2027-01-04T00:00:00Z" })];
    await readPlayReports(db, "co1", [play()], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect(ad.args[0]![2]).toBe("2027-01-04T00:00:00.000Z");
  });
  it("a staged message brings each call's deal stage; a smart one its unread calls", async () => {
    st.tables.keyword_trackers = [T("t1", { stages: ["Demo"], kind: "smart" })];
    await readPlayReports(db, "co1", [play()], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect(ad.args[0]![3]).toEqual({ companyId: "co1" });
    expect(ad.args[0]![4]).toMatchObject({ smart: true });
  });
  it("a stopped play is read to its stop; one with an end day to two days after it", async () => {
    await readPlayReports(db, "co1", [play({ stoppedAt: "2027-01-05T12:00:00Z" })], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect((ad.args[0]![4] as { until: string }).until).toBe("2027-01-05T12:00:00.000Z");
    ad.args = [];
    await readPlayReports(db, "co1", [play({ endsOn: "2027-01-06" })], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect((ad.args[0]![4] as { until: string }).until).toBe("2027-01-08T00:00:00.000Z");
  });
  it("closes are read for lost deals as well as won, every group of 150", async () => {
    const deals = Array.from({ length: 160 }, (_, i) => `d${i}`);
    ad.inputs = { sessionsInWindow: 160, calls: deals.map((d, i) => ({ sessionId: `s${i}`, repId: "r1", startedAt: "2027-01-05T10:00:00Z", version: 1 })), hitsByTracker: new Map([["t1", []]]), smartUnread: new Set() };
    st.tables.remote_prospect_calls = deals.map((d, i) => ({ session_id: `s${i}`, prospect_id: d }));
    st.tables.remote_prospects_current = deals.map((d, i) => ({ id: d, status: i % 2 ? "lost" : "won" }));
    await readPlayReports(db, "co1", [play()], { timeZone: "UTC", weekStart: 1 }, NOW);
    expect(st.rpc.map((c) => c.length)).toEqual([150, 10]);
    expect(st.rpc.flat().sort()).toEqual([...deals].sort());
  });
});

describe("playWindows", () => {
  it("merges overlapping spans, keeps apart ones apart, and drops empty ones", () => {
    expect(playWindows([{ id: "a", from: 10, to: 20 }, { id: "b", from: 15, to: 30 }, { id: "c", from: 40, to: 50 }, { id: "d", from: 60, to: 60 }])).toEqual([
      { from: 10, to: 30, ids: ["a", "b"] },
      { from: 40, to: 50, ids: ["c"] },
    ]);
  });
});
