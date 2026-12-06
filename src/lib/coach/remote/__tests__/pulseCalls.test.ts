import { describe, it, expect } from "vitest";
import { PULSE_CALL_LIMIT, callObjections, pulseCalls, type BriefRow, type CallRow } from "../pulseCalls";

/** Pulse part 2: each call's latest brief, joined to its call, newest first; nothing shown without its call. */
const brief = (session_id: string, v: number, kp: string[], ns: string[] = []): BriefRow => ({
  session_id, transcript_version: v, created_at: "2026-12-06T10:00:00Z",
  key_points: kp.map((text, seq) => ({ text, seq })), next_steps: ns.map((text, seq) => ({ text, seq })),
});
const call = (id: string, started_at: string, agent_id = "rep-1", client_label: string | null = "Acme call"): CallRow => ({ id, agent_id, client_label, started_at });
const run = (briefs: BriefRow[], calls: CallRow[]) =>
  pulseCalls({ briefs, calls, names: new Map([["rep-1", "Pat Rep"]]), deals: new Map([["s1", "Acme renewal"]]) });

describe("pulseCalls", () => {
  it("keeps each call's latest transcript version only", () => {
    const out = run([brief("s1", 1, ["old point"]), brief("s1", 2, ["new point"])], [call("s1", "2026-12-06T09:00:00Z")]);
    expect(out).toHaveLength(1);
    expect(out[0]!.keyPoints).toEqual(["new point"]);
  });

  it("joins the rep's name, the call label and the linked deal", () => {
    const [x] = run([brief("s1", 1, ["Budget approved"], ["Send the quote"])], [call("s1", "2026-12-06T09:00:00Z")]);
    expect(x).toEqual({ sessionId: "s1", at: "2026-12-06T09:00:00Z", repName: "Pat Rep", callLabel: "Acme call", dealName: "Acme renewal", keyPoints: ["Budget approved"], nextSteps: ["Send the quote"], objections: [] });
  });

  it("drops a brief whose call the caller can't read, and a brief with nothing in it", () => {
    expect(run([brief("s9", 1, ["hidden"])], [])).toEqual([]);
    expect(run([brief("s1", 1, [], [])], [call("s1", "2026-12-06T09:00:00Z")])).toEqual([]);
  });

  it("caps each list at two points and skips malformed items", () => {
    const b: BriefRow = { ...brief("s1", 1, ["a", "b", "c"]), next_steps: [{ text: "  " }, { nope: 1 }, "x", { text: "Call back" }] };
    const [x] = run([b], [call("s1", "2026-12-06T09:00:00Z")]);
    expect(x!.keyPoints).toEqual(["a", "b"]);
    expect(x!.nextSteps).toEqual(["Call back"]);
  });

  it("orders newest call first and caps the feed", () => {
    const briefs = Array.from({ length: PULSE_CALL_LIMIT + 5 }, (_, i) => brief(`s${i}`, 1, ["p"]));
    const calls = briefs.map((b, i) => call(b.session_id, `2026-12-0${1 + (i % 6)}T${String(i % 24).padStart(2, "0")}:00:00Z`));
    const out = run(briefs, calls);
    expect(out).toHaveLength(PULSE_CALL_LIMIT);
    for (let i = 1; i < out.length; i++) expect(out[i - 1]!.at >= out[i]!.at).toBe(true);
    expect(out[0]!.callLabel).toBe("Acme call");
  });

  it("a blank label reads as none, and an unknown rep as no name", () => {
    const [x] = pulseCalls({ briefs: [brief("s2", 1, ["p"])], calls: [call("s2", "2026-12-06T09:00:00Z", "rep-x", "  ")], names: new Map(), deals: new Map() });
    expect(x!.callLabel).toBeNull();
    expect(x!.repName).toBeNull();
    expect(x!.dealName).toBeNull();
  });
});

describe("callObjections", () => {
  const o = (session_id: string, v: number, category: string, handled: boolean) => ({ session_id, transcript_version: v, category, handled });

  it("uses the latest read version only, each type once, unhandled first, in the tracker's words", () => {
    const m = callObjections([o("s1", 1, "trust", false), o("s1", 2, "price", true), o("s1", 2, "timing", true), o("s1", 2, "timing", false)]);
    // Alphabetical would put Price first: Timing leads because it went unhandled once.
    expect(m.get("s1")).toEqual([{ label: "Timing", handled: false }, { label: "Price", handled: true }]);
  });

  it("an unknown type reads as Other, and a call with no rows has no entry (never 'no objections')", () => {
    const m = callObjections([o("s1", 1, "weird", true)]);
    expect(m.get("s1")).toEqual([{ label: "Other", handled: true }]);
    expect(m.has("s2")).toBe(false);
  });

  it("reaches the call card", () => {
    const [x] = pulseCalls({
      briefs: [brief("s1", 1, ["p"])], calls: [call("s1", "2026-12-06T09:00:00Z")], names: new Map(), deals: new Map(),
      objections: [o("s1", 1, "no_need", false)],
    });
    expect(x!.objections).toEqual([{ label: "No need", handled: false }]);
  });
});
