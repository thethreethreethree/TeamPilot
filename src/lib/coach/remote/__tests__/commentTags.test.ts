import { describe, it, expect } from "vitest";
import { cleanTag, pitchesWithTag, splitTags, tagsIn } from "../commentTags";
import { parseCallSearch } from "../search";

/**
 * Hashtags in call comments (Phase 15d; Gong F9.8): what counts as a tag, the same rule for links and for search; a
 * comment's current words decide (latest revision; removed → none).
 */
describe("what counts as a tag", () => {
  it("#word at a word start, any case, each once; not inside a word, a link fragment or an entity", () => {
    expect(tagsIn("Great #Pricing close, #pricing again and #next-step. #ok_2")).toEqual(["pricing", "next-step", "ok_2"]);
    expect(tagsIn("see page#section, &#39; and C#")).toEqual([]);
    expect(tagsIn("#" + "a".repeat(41))).toEqual([]);
  });
  it("splitting for links keeps every character, and only tags are links", () => {
    const parts = splitTags("Watch #pricing at 4:10.");
    expect(parts).toEqual([{ text: "Watch " }, { text: "#pricing", tag: "pricing" }, { text: " at 4:10." }]);
    expect(parts.map((p) => p.text).join("")).toBe("Watch #pricing at 4:10.");
  });
  it("a searched tag is cleaned the same way", () => {
    expect(cleanTag(" #Pricing ")).toBe("pricing");
    expect(cleanTag("two words")).toBeNull();
    expect(cleanTag("%")).toBeNull();
  });
});

describe("which calls carry a tag", () => {
  it("the latest revision decides; a removed comment carries none; no revision keeps the first body", () => {
    const comments = [
      { id: "c1", pitch_id: "p1", body: "#pricing" }, // edited away
      { id: "c2", pitch_id: "p2", body: "nothing" }, // edited in
      { id: "c3", pitch_id: "p3", body: "#pricing" }, // removed
      { id: "c4", pitch_id: "p4", body: "#Pricing here" }, // untouched
    ];
    const revisions = [
      { id: 1, comment_id: "c1", body: "no tag now", removed: false },
      { id: 2, comment_id: "c2", body: "now #pricing", removed: false },
      { id: 3, comment_id: "c3", body: null, removed: true },
    ];
    expect([...pitchesWithTag(comments, revisions, "pricing")].sort()).toEqual(["p2", "p4"]);
  });
});

describe("search takes ?tag=", () => {
  it("cleaned; refused when it isn't a tag", () => {
    expect(parseCallSearch(new URLSearchParams("tag=%23Pricing"))).toMatchObject({ filters: { tag: "pricing" } });
    expect(parseCallSearch(new URLSearchParams("tag=two%20words"))).toEqual({ error: expect.stringMatching(/tag/i) });
  });
});
