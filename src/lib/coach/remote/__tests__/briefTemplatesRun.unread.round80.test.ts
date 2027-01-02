import { describe, it, expect, vi } from "vitest";

/**
 * Supervisor round 80: a brief's tracker section never says "wasn't heard" about a call a SMART tracker never read (its AI
 * read failed or didn't run, 0561/0627); it says the call hasn't been read for it. Keyword trackers, and smart trackers
 * that did read the call, answer as before. A failed read of either is a failed read.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ customBriefCoach: vi.fn() }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
import { loadTrackerHits, withTrackerAnswers } from "../briefTemplatesRun";
import { NOT_HEARD, NOT_READ, trackerAnswer } from "../briefTemplates";

const LINES = [{ seq: 1, speaker: "customer", text: "We have 20k.", atMs: 500 }];
const db = (t: { scans: unknown[]; kinds: unknown[]; failKinds?: boolean; failScans?: boolean }) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
    const res = () =>
      table === "keyword_trackers"
        ? t.failKinds ? { data: null, error: { message: "down" } } : { data: t.kinds, error: null }
        : table === "smart_tracker_scans"
          ? t.failScans ? { data: null, error: { message: "down" } } : { data: t.scans, error: null }
          : { data: [], error: null };
    q.range = async (from: number) => (from > 0 ? { data: [], error: null } : res());
    q.then = (r: (v: unknown) => unknown) => r(res());
    return q;
  },
}) as never;
const SECTIONS = [
  { question: "Locked in?", instructions: "", trackerId: "smart-unread" },
  { question: "Asked for the sale?", instructions: "", trackerId: "smart-read" },
  { question: "Pricing?", instructions: "", trackerId: "kw" },
];
const KINDS = [{ id: "smart-unread", kind: "smart" }, { id: "smart-read", kind: "smart" }, { id: "kw", kind: "keyword" }];

describe("brief tracker sections on a call a smart tracker never read (supervisor round 80)", () => {
  it("says it hasn't been read for that tracker; the others say 'wasn't heard'", async () => {
    const hits = await loadTrackerHits(db({ kinds: KINDS, scans: [{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["smart-unread"] }] }), "s1", 1, ["smart-unread", "smart-read", "kw"]);
    expect(hits).not.toBeNull();
    expect([...hits!.unread!]).toEqual(["smart-unread"]);
    const out = withTrackerAnswers(SECTIONS.map((s) => ({ question: s.question, answer: "", seqs: [] })), SECTIONS, hits!, LINES as never);
    expect(out.map((a) => a.answer)).toEqual([NOT_READ, NOT_HEARD, NOT_HEARD]);
  });
  it("a read that failed for every smart tracker marks only smart ones, never a keyword tracker", async () => {
    const hits = await loadTrackerHits(db({ kinds: KINDS, scans: [{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: null }] }), "s1", 1, ["smart-unread", "smart-read", "kw"]);
    expect([...hits!.unread!].sort()).toEqual(["smart-read", "smart-unread"]);
  });
  it("a hit found still shows, even on a call left partly unread", () => {
    expect(trackerAnswer(SECTIONS[0]!, [{ seq: 1, matched: "locked" }], LINES as never, true).answer).toMatch(/^Heard on 1 line/);
  });
  it("a failed read of the tracker kinds or the smart reads is a failed read", async () => {
    expect(await loadTrackerHits(db({ kinds: KINDS, scans: [], failKinds: true }), "s1", 1, ["kw"])).toBeNull();
    expect(await loadTrackerHits(db({ kinds: KINDS, scans: [], failScans: true }), "s1", 1, ["smart-read"])).toBeNull();
  });
});
