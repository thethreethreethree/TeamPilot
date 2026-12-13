import { describe, it, expect } from "vitest";
import { mergeFeed, type FeedItem } from "../activityFeed";

/** C-CI-88: one feed, newest first, capped and saying so. */
const call = (at: string): FeedItem => ({ kind: "call", at, repId: "r", sessionId: at, label: null, inProgress: false, outcome: null });
const deal = (at: string): FeedItem => ({ kind: "deal", at, prospectId: "p", name: "Acme", change: "won", repId: "r" });

describe("mergeFeed", () => {
  it("merges kinds newest first and leaves the input untouched", () => {
    const items = [call("2026-12-10T10:00:00Z"), deal("2026-12-12T10:00:00Z"), call("2026-12-11T10:00:00Z")];
    expect(mergeFeed(items).items.map((x) => x.at)).toEqual(["2026-12-12T10:00:00Z", "2026-12-11T10:00:00Z", "2026-12-10T10:00:00Z"]);
    expect(items[0]!.at).toBe("2026-12-10T10:00:00Z");
    expect(mergeFeed(items).capped).toBe(false);
  });
  it("past the cap the newest are kept and capped is said", () => {
    const r = mergeFeed([call("2026-12-01T00:00:00Z"), call("2026-12-03T00:00:00Z"), call("2026-12-02T00:00:00Z")], 2);
    expect(r).toEqual({ items: [call("2026-12-03T00:00:00Z"), call("2026-12-02T00:00:00Z")], capped: true });
  });
});
