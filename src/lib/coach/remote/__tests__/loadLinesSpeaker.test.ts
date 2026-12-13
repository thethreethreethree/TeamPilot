import { describe, it, expect, vi } from "vitest";

/**
 * Review 2026-12-13: the transcript stores the rep as 'agent' (0070), and every prompt built from loadLines names the rep
 * 'rep' — so rep lines reached the AI as UNCLEAR in Ask, follow-ups and briefs. loadLines normalises once.
 */
vi.mock("server-only", () => ({}));
import { loadLines, numberedTranscript, speakerOf } from "../followThrough";
import { numberAcross } from "../askCoach";

const rows = [
  { seq: 1, speaker: "agent", text: "Thanks for taking the call.", spoken_at: null, version: 1 },
  { seq: 2, speaker: "customer", text: "Sure.", spoken_at: null, version: 1 },
  { seq: 3, speaker: "unknown", text: "(crosstalk)", spoken_at: null, version: 1 },
];
const db = {
  from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) q[m] = () => q;
    q.range = async (from: number) => ({ data: from === 0 ? rows : [], error: null });
    return q;
  },
};

describe("transcript speaker words", () => {
  it("speakerOf maps the stored values", () => {
    expect([speakerOf("agent"), speakerOf("rep"), speakerOf("customer"), speakerOf("unknown"), speakerOf("x")]).toEqual(["rep", "rep", "customer", "unknown", "unknown"]);
  });
  it("loadLines hands the prompts 'rep', so the rep's lines read REP, not UNCLEAR", async () => {
    const r = await loadLines(db as never, "s1", "2026-12-01T00:00:00Z");
    expect(r?.lines.map((l) => l.speaker)).toEqual(["rep", "customer", "unknown"]);
    const follow = numberedTranscript(r!.lines);
    expect(follow).toContain("REP: Thanks for taking the call.");
    const ask = numberAcross([{ sessionId: "s1", label: "Call", lines: r!.lines }]).text;
    expect(ask).toContain("REP: Thanks for taking the call.");
    expect(ask).toContain("CUSTOMER: Sure.");
    expect(ask).toContain("UNCLEAR: (crosstalk)");
  });
});
