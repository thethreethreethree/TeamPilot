import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ followThroughCoach: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// Sweep 2026-12-26: the read holds a server run claim per transcript version; a stand-in records it.
const claim = vi.hoisted(() => ({ taken: false, keys: [] as Array<{ key: string; staleMs: number }>, released: 0 }));
vi.mock("@/lib/api/aiRunClaim", () => ({
  aiRunStaleMs: (s: number) => (s + 60) * 1000,
  claimServerRun: vi.fn(async (a: { key: string; staleMs: number }) => {
    claim.keys.push({ key: a.key, staleMs: a.staleMs });
    return claim.taken ? null : async () => { claim.released += 1; };
  }),
}));

import { numberedTranscript, parseFollowThrough, runFollowThrough, type Line } from "../followThrough";
import { followThroughCoach } from "@/lib/claude";

const lines: Line[] = [
  { seq: 1, speaker: "rep", text: "Thanks for taking the call.", atMs: 0 },
  { seq: 2, speaker: "customer", text: "Call me back Thursday, I need to check with my wife.", atMs: 65_000 },
  { seq: 3, speaker: "rep", text: "I'll send the quote tonight.", atMs: 80_000 },
];
const callDate = new Date("2026-11-20T15:00:00Z");
const json = (o: unknown) => JSON.stringify(o);

describe("numberedTranscript", () => {
  it("numbers each line with its seq and time", () => {
    expect(numberedTranscript(lines).split("\n")[1]).toBe("[2] (1:05) CUSTOMER: Call me back Thursday, I need to check with my wife.");
  });
});

describe("parseFollowThrough — the transcript decides what survives", () => {
  it("keeps a callback whose quote is in its line, with a real date", () => {
    const r = parseFollowThrough(
      json({ outcome: { value: "follow_up", why: "Asked for a callback.", seq: 2 }, callbacks: [{ what: "Call back", due: "2026-11-26", quote: "call me back Thursday", seq: 2 }] }),
      lines,
      callDate,
    );
    expect(r.suggestedOutcome).toBe("follow_up");
    expect(r.outcomeSeq).toBe(2);
    expect(r.callbacks).toEqual([{ what: "Call back", due: "2026-11-26", quote: "call me back Thursday", seq: 2, atMs: 65_000 }]);
  });
  it("drops a callback whose quote is not in the line it cites (invented)", () => {
    const r = parseFollowThrough(json({ outcome: null, callbacks: [{ what: "Send contract", due: null, quote: "send me the contract", seq: 2 }] }), lines, callDate);
    expect(r.callbacks).toEqual([]);
  });
  it("a date before the call or past 180 days becomes null, not a guess", () => {
    const r = parseFollowThrough(
      json({ callbacks: [
        { what: "a", due: "2026-10-01", quote: "send the quote tonight", seq: 3 },
        { what: "b", due: "2027-12-01", quote: "send the quote tonight", seq: 3 },
      ] }),
      lines,
      callDate,
    );
    expect(r.callbacks.map((c) => c.due)).toEqual([null, null]);
  });
  it("an unknown outcome or a seq that is not a line → no suggestion", () => {
    expect(parseFollowThrough(json({ outcome: { value: "maybe", seq: 2 } }), lines, callDate).suggestedOutcome).toBeNull();
    expect(parseFollowThrough(json({ outcome: { value: "sold", seq: 99 } }), lines, callDate).suggestedOutcome).toBeNull();
  });
  it("not JSON → empty read (never a throw)", () => {
    expect(parseFollowThrough("sorry", lines, callDate)).toEqual({ suggestedOutcome: null, why: null, outcomeSeq: null, callbacks: [] });
  });
  it("caps callbacks at 5", () => {
    const many = Array.from({ length: 8 }, () => ({ what: "x", due: null, quote: "quote tonight", seq: 3 }));
    expect(parseFollowThrough(json({ callbacks: many }), lines, callDate).callbacks).toHaveLength(5);
  });
});

describe("runFollowThrough tells the AI the call's day in the company zone (review 2026-12-20)", () => {
  const db = (zone: string | null) => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) b[m] = () => b;
      b.maybeSingle = async () =>
        t === "coaching_sessions"
          ? { data: { id: "s1", company_id: "co1", agent_id: "r", context: "phone", session_kind: "sales", started_at: "2026-12-08T02:00:00Z", audio_started_at: null }, error: null }
          : t === "companies"
            ? { data: { timezone: zone }, error: null }
            : { data: null, error: null };
      b.range = async (a: number) => ({ data: a > 0 ? [] : [{ seq: 1, speaker: "agent", text: "Hi", spoken_at: null, version: 1 }, { seq: 2, speaker: "customer", text: "Call me tomorrow", spoken_at: null, version: 1 }], error: null });
      return b;
    },
  });
  it("an evening Pacific call is dated its own day, not the UTC next day", async () => {
    const coach = followThroughCoach as unknown as ReturnType<typeof vi.fn>;
    coach.mockResolvedValue({ suppressed: true, text: "" });
    await runFollowThrough("s1", db("America/Los_Angeles") as never);
    expect((coach.mock.calls.at(-1)![0] as { userMessage: string }).userMessage).toMatch(/^Call date: 2026-12-07\n/);
    await runFollowThrough("s1", db(null) as never);
    expect((coach.mock.calls.at(-1)![0] as { userMessage: string }).userMessage).toMatch(/^Call date: 2026-12-08\n/);
  });
});

describe("runFollowThrough holds one read of a transcript version at a time (sweep 2026-12-26)", () => {
  const db = (existing: boolean) => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) b[m] = () => b;
      b.maybeSingle = async () =>
        t === "coaching_sessions"
          ? { data: { id: "s1", company_id: "co1", agent_id: "r", context: "phone", session_kind: "sales", started_at: "2026-12-08T18:00:00Z", audio_started_at: null }, error: null }
          : t === "session_follow_through" && existing
            ? { data: { id: "ft9" }, error: null }
            : { data: null, error: null };
      b.range = async (a: number) => ({ data: a > 0 ? [] : [{ seq: 1, speaker: "agent", text: "Hi", spoken_at: null, version: 3 }, { seq: 2, speaker: "customer", text: "Call me tomorrow", spoken_at: null, version: 3 }], error: null });
      return b;
    },
  });
  const coach = () => followThroughCoach as unknown as ReturnType<typeof vi.fn>;
  beforeEach(() => { claim.taken = false; claim.keys = []; claim.released = 0; coach().mockReset(); coach().mockResolvedValue({ suppressed: true, text: "" }); });

  it("a read another run holds is left to it: no AI call, and the caller is told", async () => {
    claim.taken = true;
    const onBusy = vi.fn();
    expect(await runFollowThrough("s1", db(false) as never, { onBusy })).toBeNull();
    expect(onBusy).toHaveBeenCalledTimes(1);
    expect(coach()).not.toHaveBeenCalled();
  });

  it("claims the version's key with the post-call run's window, and gives it back after the read", async () => {
    const onBusy = vi.fn();
    await runFollowThrough("s1", db(false) as never, { onBusy });
    expect(claim.keys).toEqual([{ key: "follow_through:s1:3", staleMs: 360_000 }]);
    expect(coach()).toHaveBeenCalledTimes(1);
    expect(claim.released).toBe(1);
    expect(onBusy).not.toHaveBeenCalled();
  });

  it("gives the claim back when the AI call throws", async () => {
    coach().mockRejectedValue(new Error("down"));
    expect(await runFollowThrough("s1", db(false) as never)).toBeNull();
    expect(claim.released).toBe(1);
  });

  it("a version already read takes no claim and pays nothing", async () => {
    expect(await runFollowThrough("s1", db(true) as never)).toBe("ft9");
    expect(claim.keys).toEqual([]);
    expect(coach()).not.toHaveBeenCalled();
  });
});
