// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { KEPT_DRAFT_KEY, OLD_KEPT_DRAFT_KEY, readKeptDraft } from "../PlaybookDraft";

/**
 * Supervisor round 61: the previous release kept a playbook draft under "rss.playbook.draft". A tab that kept one there
 * before the update reads it once and it moves to the current key; one of another shape is dropped, not restored.
 */
afterEach(() => window.sessionStorage.clear());
const SHOWN = {
  elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "", won: 4, lost: 1, cites: [{ sessionId: "s1", seq: 3, atMs: null }] }],
  failures: [{ text: "No date.", lost: 1, cites: [] }],
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};

describe("a playbook draft kept under the old key (supervisor round 61)", () => {
  it("the old key is the previous release's", () => {
    expect(OLD_KEPT_DRAFT_KEY).toBe("rss.playbook.draft");
  });
  it("allowed: a whole draft is read and moved to the current key", () => {
    window.sessionStorage.setItem(OLD_KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Won and lost", at: Date.now() }));
    expect(readKeptDraft()).toMatchObject({ name: "Won and lost", draft: { sample: { won: 6 } } });
    expect(window.sessionStorage.getItem(OLD_KEPT_DRAFT_KEY)).toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem(KEPT_DRAFT_KEY) ?? "null")).toMatchObject({ name: "Won and lost" });
  });
  it("refused: one of another shape, older than a day, or not JSON is dropped and not moved", () => {
    for (const raw of [JSON.stringify({ draft: { ...SHOWN, sample: undefined }, name: "x", at: Date.now() }), JSON.stringify({ draft: SHOWN, name: "x", at: Date.now() - 25 * 3_600_000 }), "{not json"]) {
      window.sessionStorage.setItem(OLD_KEPT_DRAFT_KEY, raw);
      expect(readKeptDraft()).toBeNull();
      expect(window.sessionStorage.getItem(OLD_KEPT_DRAFT_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(KEPT_DRAFT_KEY)).toBeNull();
    }
  });
  it("the current key wins over the old one", () => {
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Current", at: Date.now() }));
    window.sessionStorage.setItem(OLD_KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Old", at: Date.now() }));
    expect(readKeptDraft()?.name).toBe("Current");
  });
});
