import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn() }));
vi.mock("../../engage/agents", () => ({ runAgent: vi.fn() }));
import { actedBeforeSnapshot, atRiskDayKey, atRiskFireKey, atRiskFires, type PriorLevel } from "../daily";

const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: null, closeDate: "2026-11-20", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null, ...o });
const agent = { id: "ag", company_id: "co1", owner_id: "m", name: "At risk", trigger: { kind: "deal_at_risk" as const }, actions: [] };
const snap = (day: string, level: string | null, readAt?: string | null): Map<string, PriorLevel> => new Map([["d1", { day, level, readAt }]]);
const fires = (day: string, prior: Map<string, PriorLevel>, claims: Record<string, string>, fired: string[] = [], today = false) =>
  atRiskFires([agent] as never, [deal("d1")] as never, day, new Set(fired), prior, undefined, "UTC", { today, dayClaims: new Map(Object.entries(claims)) }).map((f) => f.fireKey);

describe("cross-exam 81: actedBeforeSnapshot timestamp edges", () => {
  it("parses PostgREST's microsecond timestamptz (+00:00) the same as the ISO readAt", () => {
    expect(Date.parse("2026-11-27T10:00:00.123456+00:00")).toBe(Date.parse("2026-11-27T10:00:00.123Z"));
    expect(Number.isNaN(Date.parse("2026-11-27T10:00:00.123456+00:00"))).toBe(false);
  });
  it("a claim 0.9 ms AFTER the read (same ms after truncation) counts as a recovery: the missed turn acts again", () => {
    // read at .123000 (server, ms precision), claim at .123900 (db, us precision): truly after the read
    expect(actedBeforeSnapshot("2026-11-27T10:00:00.123900+00:00", { day: "2026-11-27", level: "ok", readAt: "2026-11-27T10:00:00.123Z" })).toBe(false);
  });
  it("an unparseable claim time reads as 'before the read' (NaN > x is false) — fails toward acting", () => {
    expect(actedBeforeSnapshot("garbage", { day: "2026-11-27", level: "ok", readAt: "2026-11-27T10:00:00.123Z" })).toBe(false);
  });
  it("an unparseable read time also fails toward acting", () => {
    expect(actedBeforeSnapshot("2026-11-27T10:00:01Z", { day: "2026-11-27", level: "ok", readAt: "not a time" })).toBe(false);
  });
  it("no read time (pre-0627) with a day claim never acts twice", () => {
    expect(fires("2026-11-28", snap("2026-11-27", "ok", null), { [`ag|${atRiskDayKey("d1", "2026-11-27")}`]: "2026-11-27T01:00:00Z" })).toEqual([]);
  });
});

describe("cross-exam 81: recovery vs missed turn", () => {
  const D = "2026-11-27", D1 = "2026-11-28";
  it("acted on D before the night read, recovered in D's snapshot, at risk on D+1: acts again", () => {
    expect(fires(D1, snap(D, "ok", "2026-11-27T05:15:00Z"), { [`ag|${atRiskDayKey("d1", D)}`]: "2026-11-27T03:00:00Z" })).toEqual([atRiskFireKey("d1", D)]);
  });
  it("a save on D acted after the night's read; D's stale snapshot says ok: the next night leaves it", () => {
    expect(fires(D1, snap(D, "ok", "2026-11-27T05:15:00Z"), { [`ag|${atRiskDayKey("d1", D)}`]: "2026-11-27T05:15:02Z" })).toEqual([]);
  });
  it("a save on D after the night wrote D's snapshot, keyed atrisk:D: the next night finds the turn key taken", () => {
    expect(fires(D1, snap(D, "ok", "2026-11-27T05:15:00Z"), { [`ag|${atRiskDayKey("d1", D)}`]: "2026-11-27T09:00:00Z" }, [`ag|${atRiskFireKey("d1", D)}`])).toEqual([]);
  });
  it("EDGE (needs two rare events): night for D writes D's snapshot after the company's midnight; a save on D+1 acted in that window (atriskday:D+1, atrisk:D-1). On D+1 the shared day key stops a second action, but if no D+1 snapshot is written (night for D+1 missed) a check on D+2 acts again for the same turn", () => {
    const claims = { [`ag|${atRiskDayKey("d1", D1)}`]: "2026-11-28T00:00:30Z" };
    const fired = [`ag|${atRiskFireKey("d1", "2026-11-26")}`, `ag|${atRiskDayKey("d1", D1)}`];
    // D+1 night: atriskday:D+1 was taken after D's read, so the turn is left out before any claim (round 81 fix).
    expect(fires(D1, snap(D, "ok", "2026-11-27T23:58:00Z"), claims, fired)).toEqual([]);
    // D+2 save, newest snapshot still D: the lookup is for atriskday:D (the snapshot's day), not atriskday:D+1 -> acts again.
    expect(fires("2026-11-29", snap(D, "ok", "2026-11-27T23:58:00Z"), claims, [], true)).toEqual([]);
  });
});
