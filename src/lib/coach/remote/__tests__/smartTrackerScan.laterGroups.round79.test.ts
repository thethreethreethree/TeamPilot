import { describe, it, expect, vi, beforeEach } from "vitest";

/** Cross-exam round 79: the later-group paths of the grouped smart read, written group by group and capped at three reads. */
type Ans = { text?: string; suppressed?: boolean; throws?: boolean };
const ai = vi.hoisted(() => ({ calls: [] as Array<{ userMessage: string }>, answers: [] as Ans[] }));
vi.mock("@/lib/claude", () => ({
  smartTrackerCoach: vi.fn(async (a: { userMessage: string }) => {
    ai.calls.push(a);
    const x = ai.answers.shift() ?? { text: '{"hits":[]}' };
    if (x.throws) throw new Error("provider down");
    return { text: x.text ?? "", suppressed: !!x.suppressed };
  }),
}));
const fired = vi.hoisted(() => ({ heard: [] as string[][] }));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: vi.fn(async (_a: unknown, e: { heard: string[] }) => { fired.heard.push(e.heard); }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));
import { scanSmartTrackers } from "../smartTrackerScan";

function fake(opts: { session?: Record<string, unknown> | null; trackers?: unknown[]; segs?: unknown[]; stored?: unknown[]; companyTz?: string }) {
  const inserts: unknown[] = [];
  const scans: unknown[] = []; // 0561: each full read's outcome
  const filters: Array<[string, string, unknown]> = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    // The two tracker reads (cross-exam round 77): live ones, and ones switched off after a time; each honours its own filters.
    const own: { active?: boolean; gt?: string; limit?: number } = {};
    for (const m of ["select", "order", "range"]) b[m] = () => b; // range: the paged transcript read (Phase 16c)
    b.limit = (n: number) => ((own.limit = n), b);
    b.eq = (k: string, v: unknown) => (filters.push([table, k, v]), k === "active" && (own.active = v as boolean), b);
    b.gt = (k: string, v: string) => (filters.push([table, `gt:${k}`, v]), (own.gt = v), b);
    b.maybeSingle = async () => ({ data: table === "companies" ? { timezone: opts.companyTz ?? "UTC" } : opts.session ?? null, error: null });
    const trackersFor = () =>
      ((opts.trackers ?? []) as Array<{ active?: boolean; deactivated_at?: string | null }>).filter((t) =>
        own.active === false ? t.active === false && (!own.gt || String(t.deactivated_at ?? "") > own.gt) : own.active === true ? t.active !== false : true,
      ).slice(0, own.limit ?? Infinity);
    b.then = (res: (v: unknown) => unknown) =>
      res({ data: table === "keyword_trackers" ? trackersFor() : table === "tracker_hits" ? opts.stored ?? [] : opts.segs ?? [], error: null });
    b.insert = async (rows: unknown) => ((table === "smart_tracker_scans" ? scans : inserts).push(rows), { error: null });
    return b;
  };
  return { db: { from } as never, inserts, filters, scans };
}
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z", audio_started_at: null };
const T = [
  { id: "t1", name: "Locked in", phrases: ["We're locked into a contract"], side: "customer", kind: "smart" },
  { id: "t2", name: "Asks for the sale", phrases: ["Can we get you started today"], side: "rep", kind: "smart" },
];
const SEGS = [
  { speaker: "customer", text: "Honestly our Comcast deal doesn't end till June", seq: 3, spoken_at: "2026-11-15T10:01:05.000Z", version: 2 },
  { speaker: "agent", text: "Shall I set it up for you now?", seq: 4, spoken_at: null, version: 2 },
];
const tr = (id: string, active: boolean, off: string | null) => ({ ...T[0], id, name: `N-${id}`, active, deactivated_at: off });
const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
const off = Array.from({ length: 15 }, (_, i) => tr(`off${String(i).padStart(2, "0")}`, false, `2026-11-${String(16 + (i % 10))}T00:00:00.000Z`));
const hit = '{"hits":[{"tracker":1,"line":3,"example":1}]}';
// A "not read yet" row first (supervisor round 80), then the outcome: the trackers left unread named (0627).
const outcome = (scans: unknown[]) => {
  expect(scans).toHaveLength(2);
  expect(scans[0]).toEqual(expect.objectContaining({ ok: false }));
  expect(scans[0]).not.toHaveProperty("unread_tracker_ids");
  return scans[1] as { ok: boolean; unread_tracker_ids?: string[] };
};

beforeEach(() => {
  ai.calls = [];
  ai.answers = [];
  fired.heard = [];
});

describe("grouped smart read: later groups", () => {
  it("a later group that throws keeps the live hits and marks the call unread", async () => {
    ai.answers = [{ text: hit }, { throws: true }, { text: hit }];
    const { db, inserts, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(2);
    expect(ai.calls).toHaveLength(3);
    expect(JSON.stringify(inserts)).toContain('"tracker_id":"live0"');
    const o = outcome(scans);
    expect(o.ok).toBe(false);
    // The group that threw: ten switched-off trackers, no live one.
    expect(o.unread_tracker_ids).toHaveLength(10);
    expect(o.unread_tracker_ids!.every((id) => id.startsWith("off"))).toBe(true);
  });
  it("a later group suppressed (the §3.4 control switches on mid-scan) marks the call unread and reads no further group", async () => {
    ai.answers = [{ text: hit }, { suppressed: true }, { text: hit }];
    const { db, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(1);
    expect(ai.calls).toHaveLength(2);
    // That group and every one after it: all fifteen switched-off trackers.
    expect(outcome(scans).unread_tracker_ids?.slice().sort()).toEqual(off.map((t) => t.id).sort());
  });
  it("group 2 unreadable, group 3 read: group 3's hits are still written; only live hits start agents", async () => {
    ai.answers = [{ text: hit }, { text: "not json" }, { text: hit }];
    const { db, inserts, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(2);
    const rows = JSON.stringify(inserts);
    expect(rows).toContain('"tracker_id":"live0"');
    expect(rows).toMatch(/"tracker_id":"off\d\d"/);
    expect(fired.heard).toEqual([["live0"]]);
    const o = outcome(scans);
    expect(o.unread_tracker_ids).toHaveLength(10);
    expect(o.unread_tracker_ids!.some((id) => id.startsWith("live"))).toBe(false);
  });
  it("at most three AI reads: past 30 trackers the rest aren't read and the call is left unread", async () => {
    const more = Array.from({ length: 25 }, (_, i) => tr(`more${String(i).padStart(2, "0")}`, false, `2026-11-${String(16 + (i % 10))}T00:00:00.000Z`));
    const { db, scans } = fake({ session: S, trackers: [...live, ...more], segs: SEGS });
    await scanSmartTrackers("s1", db);
    expect(ai.calls).toHaveLength(3);
    for (const c of ai.calls) expect(c.userMessage).toContain("Comcast");
    // Only the five past the cap are unread; the live ten and the twenty read keep the call.
    const o = outcome(scans);
    expect(o.ok).toBe(false);
    expect(o.unread_tracker_ids).toHaveLength(5);
    expect(o.unread_tracker_ids!.every((id) => id.startsWith("more"))).toBe(true);
  });
  it("the live group's hits are written before a later group is read", async () => {
    let writtenBeforeSecond = false;
    const { db, inserts } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    ai.answers = [{ text: hit }];
    const spy = vi.mocked((await import("@/lib/claude")).smartTrackerCoach);
    spy.mockImplementationOnce(async (a: { userMessage: string }) => (ai.calls.push(a), { text: hit, suppressed: false }) as never);
    spy.mockImplementationOnce(async (a: { userMessage: string }) => ((writtenBeforeSecond = JSON.stringify(inserts).includes('"tracker_id":"live0"')), ai.calls.push(a), { text: '{"hits":[]}', suppressed: false }) as never);
    await scanSmartTrackers("s1", db);
    expect(writtenBeforeSecond).toBe(true);
  });
});
