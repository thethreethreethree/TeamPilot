import { describe, it, expect } from "vitest";
import { liveMessagesSaid, playCoversCall, playEffectiveness, playIsFor, playProblem, playStatus, type PlayMessage, type SalesPlay } from "../salesPlays";
import type { AdoptionCall, AdoptionHit } from "../adoption";

const play = (p: Partial<SalesPlay> = {}): SalesPlay => ({
  id: "p1",
  name: "Spring bundle",
  why: null,
  trackerIds: ["t1", "t2"],
  repIds: null,
  startsOn: "2027-01-01",
  endsOn: null,
  createdAt: "2027-01-01T00:00:00Z",
  stoppedAt: null,
  ...p,
});
const msg = (id: string, m: Partial<PlayMessage> = {}): PlayMessage => ({ id, name: id, created_at: "2026-12-01T00:00:00Z", ...m });
const call = (id: string, repId: string, startedAt: string, version = 1): AdoptionCall => ({ sessionId: id, repId, startedAt, version });
const hits = (m: Record<string, Array<[string, number]>>) => new Map(Object.entries(m).map(([k, v]) => [k, v.map(([sessionId, version]) => ({ sessionId, version }) as AdoptionHit)]));

describe("playStatus", () => {
  it("is upcoming before its start day, on inside its days, ended after its end day", () => {
    expect(playStatus(play({ startsOn: "2027-02-01" }), "2027-01-31")).toBe("upcoming");
    expect(playStatus(play({ endsOn: "2027-01-10" }), "2027-01-10")).toBe("on");
    expect(playStatus(play({ endsOn: "2027-01-10" }), "2027-01-11")).toBe("ended");
    expect(playStatus(play(), "2030-01-01")).toBe("on");
  });
  it("a stop ends it at once, even before its end day", () => {
    expect(playStatus(play({ stoppedAt: "2027-01-05T10:00:00Z", endsOn: "2027-03-01" }), "2027-01-06")).toBe("ended");
  });
});

describe("playIsFor", () => {
  it("everyone when it names no reps; only the named reps otherwise", () => {
    expect(playIsFor(play(), "r9")).toBe(true);
    expect(playIsFor(play({ repIds: ["r1"] }), "r1")).toBe(true);
    expect(playIsFor(play({ repIds: ["r1"] }), "r2")).toBe(false);
  });
});

describe("playCoversCall", () => {
  it("leaves out a call before the play was launched, even inside its start day", () => {
    const p = play({ startsOn: "2027-01-01", createdAt: "2027-01-03T12:00:00Z" });
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-03T11:59:00Z" })).toBe(false);
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-03T12:00:00Z" })).toBe(true);
  });
  it("leaves out a call from the moment it was stopped", () => {
    const p = play({ stoppedAt: "2027-01-05T10:00:00Z" });
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-05T09:59:00Z" })).toBe(true);
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-05T10:00:00Z" })).toBe(false);
  });
  it("reads its days in the company's time zone", () => {
    const p = play({ createdAt: "2026-12-01T00:00:00Z", startsOn: "2027-01-02", endsOn: "2027-01-02" });
    // 03:00 UTC on 2 January is still 1 January in New York.
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-02T03:00:00Z" }, "America/New_York")).toBe(false);
    expect(playCoversCall(p, { repId: "r1", startedAt: "2027-01-02T03:00:00Z" }, "UTC")).toBe(true);
  });
  it("leaves out a rep the play isn't for", () => {
    expect(playCoversCall(play({ repIds: ["r1"] }), { repId: "r2", startedAt: "2027-01-02T00:00:00Z" })).toBe(false);
  });
});

describe("liveMessagesSaid", () => {
  const messages = [
    { id: "t1", name: "Bundle", kind: "keyword" as const, phrases: ["spring bundle"], side: "rep" as const },
    { id: "t2", name: "Budget", kind: "keyword" as const, phrases: ["budget"], side: "customer" as const },
    { id: "t3", name: "Next step", kind: "smart" as const, phrases: [], side: "any" as const },
  ];
  it("ticks a message when its side says it, whole words only", () => {
    const said = liveMessagesSaid(messages, [
      { speaker: "agent", text: "Have you seen our Spring  Bundle?" },
      { speaker: "agent", text: "We talked budgets" },
    ]);
    expect([...said]).toEqual(["t1"]);
  });
  it("doesn't tick a rep message the customer said, or a line still being heard", () => {
    expect(liveMessagesSaid(messages, [{ speaker: "customer", text: "the spring bundle" }]).has("t1")).toBe(false);
    expect(liveMessagesSaid(messages, [{ speaker: "agent", text: "the spring bundle", pending: true }]).has("t1")).toBe(false);
    expect(liveMessagesSaid(messages, [{ speaker: "customer", text: "our budget is tight" }]).has("t2")).toBe(true);
  });
  it("never ticks a smart message live", () => {
    expect(liveMessagesSaid(messages, [{ speaker: "agent", text: "next step next step" }]).has("t3")).toBe(false);
  });
});

describe("playEffectiveness", () => {
  const p = play({ createdAt: "2027-01-01T00:00:00Z" });
  const messages = [msg("t1"), msg("t2")];
  const calls = [
    call("c1", "r1", "2027-01-02T10:00:00Z"),
    call("c2", "r1", "2027-01-03T10:00:00Z"),
    call("c3", "r2", "2027-01-04T10:00:00Z"),
    call("c0", "r2", "2026-12-30T10:00:00Z"), // before the launch
  ];
  it("ran = every message said on the call's current version", () => {
    const r = playEffectiveness(p, messages, calls, hits({ t1: [["c1", 1], ["c2", 1], ["c0", 1]], t2: [["c1", 1], ["c3", 1], ["c0", 1]] }));
    expect(r.calls).toBe(3);
    expect(r.ran).toBe(1);
    expect(r.rate).toBeCloseTo(1 / 3);
    expect(r.messages).toEqual([
      { trackerId: "t1", calls: 3, said: 2, rate: 2 / 3 },
      { trackerId: "t2", calls: 3, said: 2, rate: 2 / 3 },
    ]);
    expect(r.reps).toEqual([
      { repId: "r1", calls: 2, ran: 1, rate: 0.5 },
      { repId: "r2", calls: 1, ran: 0, rate: 0 },
    ]);
  });
  it("a hit on an older transcript version doesn't count", () => {
    const r = playEffectiveness(p, messages, [call("c1", "r1", "2027-01-02T10:00:00Z", 2)], hits({ t1: [["c1", 1]], t2: [["c1", 2]] }));
    expect(r.ran).toBe(0);
  });
  it("counts only calls every message listens to", () => {
    // t2 is limited to video calls: a phone call can't run the play, so it isn't a miss.
    const scoped = [msg("t1"), msg("t2", { channels: ["video"] })];
    const r = playEffectiveness(p, scoped, [{ ...call("c1", "r1", "2027-01-02T10:00:00Z"), channel: "phone" }, { ...call("c2", "r1", "2027-01-02T11:00:00Z"), channel: "video" }], hits({ t1: [["c1", 1], ["c2", 1]], t2: [["c2", 1]] }));
    expect(r.calls).toBe(1);
    expect(r.ran).toBe(1);
  });
  it("a message missing from the read (switched off) means no call counts", () => {
    const r = playEffectiveness(p, [msg("t1")], calls, hits({ t1: [["c1", 1]] }));
    expect(r.calls).toBe(0);
    expect(r.rate).toBeNull();
  });
  // Review round 75: a message switched off mid-play (0621 deactivated_at) is asked of the calls before that moment only,
  // as the rep's live guide stops showing it then; later calls are judged on the messages still on.
  it("a message switched off mid-play is asked only of the calls before it went off", () => {
    const off = [msg("t1"), msg("t2", { deactivated_at: "2027-01-02T12:00:00Z" })];
    const before = call("c1", "r1", "2027-01-02T10:00:00Z");
    const after1 = call("c2", "r1", "2027-01-02T13:00:00Z");
    const after2 = call("c3", "r2", "2027-01-02T14:00:00Z");
    const r = playEffectiveness(p, off, [before, after1, after2], hits({ t1: [["c1", 1], ["c2", 1], ["c3", 1]], t2: [["c1", 1]] }));
    expect(r.calls).toBe(3);
    expect(r.ran).toBe(3);
    expect(r.messages).toEqual([
      { trackerId: "t1", calls: 3, said: 3, rate: 1 },
      { trackerId: "t2", calls: 1, said: 1, rate: 1 },
    ]);
    // Before it went off it was still asked: a call then without it didn't run the play.
    const miss = playEffectiveness(p, off, [before], hits({ t1: [["c1", 1]] }));
    expect(miss.ran).toBe(0);
    expect(miss.calls).toBe(1);
  });
  it("a call after every message was switched off isn't counted", () => {
    const off = [msg("t1", { deactivated_at: "2027-01-02T12:00:00Z" }), msg("t2", { deactivated_at: "2027-01-02T11:00:00Z" })];
    const r = playEffectiveness(p, off, [call("c1", "r1", "2027-01-02T10:00:00Z"), call("c2", "r1", "2027-01-02T13:00:00Z")], hits({ t1: [["c1", 1]], t2: [["c1", 1]] }));
    expect(r.calls).toBe(1);
    expect(r.ran).toBe(1);
  });
  it("a message switched off after the call started is judged on the current version, smart or keyword; one switched off before its moment was kept keeps any version (review round 76)", () => {
    const repaired = call("c1", "r1", "2027-01-02T10:00:00Z", 2);
    for (const kind of ["smart", "keyword"]) {
      // Both scans re-read a repaired call with a message switched off after it started (0621).
      const off = [msg("t1"), msg("t2", { deactivated_at: "2027-01-05T00:00:00Z", active: false, kind })];
      expect(playEffectiveness(p, off, [repaired], hits({ t1: [["c1", 2]], t2: [["c1", 1]] })).ran).toBe(0);
      expect(playEffectiveness(p, off, [repaired], hits({ t1: [["c1", 2]], t2: [["c1", 2]] })).ran).toBe(1);
      // Switched off before 0621 kept the moment: no scan reads it again, so its old hit stands.
      const legacy = [msg("t1"), msg("t2", { deactivated_at: null, active: false, kind })];
      expect(playEffectiveness(p, legacy, [repaired], hits({ t1: [["c1", 2]], t2: [["c1", 1]] })).ran).toBe(1);
      expect(playEffectiveness(p, legacy, [repaired], hits({ t1: [["c1", 1]], t2: [["c1", 1]] })).ran).toBe(0);
    }
    // Still on: the current version.
    expect(playEffectiveness(p, [msg("t1"), msg("t2", { active: true })], [repaired], hits({ t1: [["c1", 2]], t2: [["c1", 1]] })).ran).toBe(0);
  });
  it("deal outcomes count a run only before the deal closed", () => {
    const dealOf = new Map([["c1", "d1"], ["c2", "d2"], ["c3", "d3"]]);
    const statusOf = new Map([["d1", "won"], ["d2", "lost"], ["d3", "won"]]);
    // d2 closed before its call: the run on c2 came after, so it counts as "not run" for the outcome.
    const closedAtOf = new Map([["d2", "2027-01-02T00:00:00Z"]]);
    const all = hits({ t1: [["c1", 1], ["c2", 1]], t2: [["c1", 1], ["c2", 1]] });
    const r = playEffectiveness(p, messages, calls, all, {}, { dealOf, statusOf, closedAtOf });
    expect(r.deals?.deals).toBe(3);
    expect(r.deals?.said).toBe(2);
    expect(r.deals?.outcomes).toMatchObject({ saidClosed: 1, saidWon: 1, notClosed: 2, notWon: 1, saidWinRate: null, notWinRate: null });
  });
});

describe("playProblem", () => {
  const ok = { name: "Spring", trackerIds: ["a"], repIds: null, startsOn: "2027-01-01", endsOn: null };
  it("accepts a plain play", () => expect(playProblem(ok)).toBeNull());
  it("names what's wrong", () => {
    expect(playProblem({ ...ok, name: "  " })).toBe("Name the play.");
    expect(playProblem({ ...ok, trackerIds: [] })).toMatch(/at least one message/);
    expect(playProblem({ ...ok, trackerIds: ["a", "b", "c", "d", "e", "f", "g"] })).toMatch(/up to 6/);
    expect(playProblem({ ...ok, trackerIds: ["a", "a"] })).toMatch(/once/);
    expect(playProblem({ ...ok, repIds: [] })).toMatch(/at least one rep/);
    expect(playProblem({ ...ok, endsOn: "2026-12-31" })).toMatch(/before the start/);
  });
});
