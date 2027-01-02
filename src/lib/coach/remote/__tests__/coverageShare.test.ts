import { describe, it, expect } from "vitest";
import { coverageShare, MIN_CALLS } from "../coverageShare";

const intel = (id: string, topics: string[]) => ({ subject: `sales_session:${id}`, payload: { intel: { topics } } });

describe("coverageShare (F10.11)", () => {
  const callIds = ["c1", "c2", "c3", "c4"];
  const trackers = [
    { id: "t1", name: "Pricing", active: true },
    { id: "t2", name: "Competitor", active: true },
    { id: "t3", name: "Old one", active: false },
    { id: "t4", name: "Retired but fired", active: false },
  ];
  it("a tracker's share is the calls it fired on (once per call), out of the period's calls", () => {
    const out = coverageShare({
      callIds,
      trackers,
      hits: [
        { trackerId: "t1", sessionId: "c1" },
        { trackerId: "t1", sessionId: "c1" }, // two hits, one call
        { trackerId: "t1", sessionId: "c3" },
        { trackerId: "t1", sessionId: "zz" }, // a call outside the period doesn't count
        { trackerId: "t4", sessionId: "c2" },
      ],
      intel: [],
    });
    expect(out).toMatchObject({ calls: 4, enough: true });
    expect(out.trackers).toMatchObject([
      { id: "t1", name: "Pricing", active: true, calls: 2, share: 0.5 },
      { id: "t4", name: "Retired but fired", active: false, calls: 1, share: 0.25 },
      { id: "t2", name: "Competitor", active: true, calls: 0, share: 0 },
    ]); // an active tracker at 0% is listed; a retired one that didn't fire isn't
  });
  it("topics come from each call's LATEST read, case-insensitively merged", () => {
    const out = coverageShare({
      callIds,
      trackers: [],
      hits: [],
      intel: [intel("c1", ["Pricing", "Timeline"]), intel("c1", ["Old topic"]), intel("c2", ["pricing"]), intel("c9", ["Pricing"])],
    });
    expect(out.topics).toEqual([
      { topic: "Pricing", calls: 2, share: 0.5, timed: 0, avgMs: null },
      { topic: "Timeline", calls: 1, share: 0.25, timed: 0, avgMs: null },
    ]); // c1's older read and the out-of-period c9 don't count
  });
  it(`under ${MIN_CALLS} calls the shares aren't meaningful`, () => {
    expect(coverageShare({ callIds: ["c1", "c2", "c3"], trackers, hits: [], intel: [] }).enough).toBe(false);
    expect(coverageShare({ callIds: [], trackers: [], hits: [], intel: [] })).toEqual({ calls: 0, enough: false, trackers: [], topics: [], timedCalls: 0 });
  });
});

describe("coverage share by what a tracker listens to (review 2026-11-26)", () => {
  it("a video-only tracker's share is over video calls only; an unscoped one over all", async () => {
    const { coverageShare } = await import("../coverageShare");
    const ids = ["v1", "v2", "v3", "v4", "p1", "p2", "p3", "p4"];
    const callInfo = new Map(ids.map((id) => [id, { startedAt: "2026-11-20T10:00:00Z", channel: id.startsWith("v") ? "video" : "phone" }]));
    const out = coverageShare({
      callIds: ids,
      callInfo,
      trackers: [{ id: "t1", name: "Screen share", active: true, channels: ["video"] }, { id: "t2", name: "Price", active: true }],
      hits: [{ trackerId: "t1", sessionId: "v1" }, { trackerId: "t1", sessionId: "v2" }, { trackerId: "t2", sessionId: "p1" }, { trackerId: "t2", sessionId: "v1" }],
      intel: [],
    });
    const t1 = out.trackers.find((t) => t.id === "t1")!;
    const t2 = out.trackers.find((t) => t.id === "t2")!;
    expect([t1.calls, t1.of, t1.share]).toEqual([2, 4, 0.5]);
    expect([t2.calls, t2.of, t2.share]).toEqual([2, 8, 0.25]);
    expect(t1.enough && t2.enough).toBe(true);
    // A tracker that listens to fewer than MIN_CALLS calls gets no share (review 2026-11-26).
    const few = coverageShare({ callIds: ids, callInfo, trackers: [{ id: "t3", name: "Late", active: true, starts_on: "2026-11-25" }], hits: [], intel: [] });
    expect(few.trackers[0]).toMatchObject({ of: 0, enough: false });
  });
});


describe("coverageShare — time per topic (Phase 23, F10.11)", () => {
  const ev = (id: string, topics: string[], topicTime?: Array<{ topic: string; ms: number | null }>) => ({ subject: `sales_session:${id}`, payload: { intel: { topics, ...(topicTime ? { topicTime } : {}) } } });
  it("averages a topic's minutes over the calls that timed it; older reads count for share, not minutes", () => {
    const out = coverageShare({
      callIds: ["c1", "c2", "c3", "c4"],
      trackers: [],
      hits: [],
      intel: [
        ev("c1", ["Pricing", "Setup"], [{ topic: "Pricing", ms: 120_000 }, { topic: "Setup", ms: 30_000 }]),
        ev("c2", ["pricing"], [{ topic: "pricing", ms: 240_000 }]),
        ev("c3", ["Pricing"]), // read before topic times: counts for the share only
        ev("c4", ["Setup"], [{ topic: "Setup", ms: null }]), // an untimed line: no minutes for that call
      ],
    });
    expect(out.timedCalls).toBe(3);
    expect(out.topics.find((t) => t.topic === "Pricing")).toEqual({ topic: "Pricing", calls: 3, share: 0.75, timed: 2, avgMs: 180_000 });
    expect(out.topics.find((t) => t.topic === "Setup")).toEqual({ topic: "Setup", calls: 2, share: 0.5, timed: 1, avgMs: 30_000 });
  });
  it("only a call's latest read counts, for minutes as for share", () => {
    const out = coverageShare({ callIds: ["c1"], trackers: [], hits: [], intel: [ev("c1", ["Pricing"], [{ topic: "Pricing", ms: 60_000 }]), ev("c1", ["Pricing"], [{ topic: "Pricing", ms: 999_000 }])] });
    expect(out.topics[0]).toMatchObject({ timed: 1, avgMs: 60_000 });
  });
});

/** A staged tracker (0420; 2026-12-08): its share is over the calls whose deal was at its stages, matched as the scan matches. */
describe("coverage of a staged tracker", () => {
  const ids = ["d1", "d2", "d3", "p1", "p2", "n1"];
  const stageOf: Record<string, string | null> = { d1: "Demo", d2: "demo", d3: " Demo ", p1: "Proposal", p2: "Proposal", n1: null };
  const callInfo = new Map(ids.map((id) => [id, { startedAt: "2026-11-20T10:00:00Z", channel: "phone", stageAtCall: stageOf[id] }]));
  const hits = [{ trackerId: "s", sessionId: "d1" }, { trackerId: "s", sessionId: "d2" }, { trackerId: "u", sessionId: "d1" }];
  it("counts only calls at its stages; an unstaged tracker still counts all", () => {
    const r = coverageShare({ callIds: ids, callInfo, trackers: [{ id: "s", name: "Staged", active: true, stages: ["Demo"] }, { id: "u", name: "All", active: true }], hits, intel: [] });
    const by = Object.fromEntries(r.trackers.map((t) => [t.id, t]));
    expect(by.s).toMatchObject({ calls: 2, of: 3, enough: false });
    expect(by.u).toMatchObject({ calls: 1, of: 6, enough: true });
  });
});

// Review round 75 (0621): a switched-off tracker's share is over the calls before it went off.
describe("coverageShare: a switched-off tracker", () => {
  it("is measured over the calls before it went off, not every call of the period", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const callInfo = new Map(ids.map((id, i) => [id, { startedAt: `2027-01-0${i + 1}T10:00:00Z`, channel: "phone" }]));
    const out = coverageShare({
      callIds: ids,
      callInfo,
      trackers: [{ id: "t", name: "Off", active: false, deactivated_at: "2027-01-05T00:00:00Z" }],
      hits: [{ trackerId: "t", sessionId: "a" }, { trackerId: "t", sessionId: "b" }],
      intel: [],
    });
    expect(out.trackers[0]).toMatchObject({ id: "t", of: 4, calls: 2, share: 0.5, enough: true });
  });
});
