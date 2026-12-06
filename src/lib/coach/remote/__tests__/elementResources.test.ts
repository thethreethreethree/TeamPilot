import { describe, it, expect } from "vitest";
import { cleanResourceUrl, cleanTitle, currentResources, isRemoteElement, lowScoreResources } from "../elementResources";

/**
 * Learning resources on a scorecard element (0416; Phase 14b, Gong F15.16): only https or an in-app path; the latest
 * row per resource decides; a call shows them only under an element it missed or partly hit, missed first.
 */
const row = (id: number, key: string, element: string, retired = false, at = `2026-11-${10 + id}T00:00:00Z`) => ({ id, resource_key: key, element_id: element, title: `T${key}`, url: `https://example.com/${key}`, retired, created_at: at });

describe("a resource's link", () => {
  it("https or a page in the app", () => {
    expect(cleanResourceUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(cleanResourceUrl(" /dashboard/remote-sales/library?item=x ")).toBe("/dashboard/remote-sales/library?item=x");
  });
  it("nothing that could run script, leave the app oddly, or break the page", () => {
    for (const bad of ["javascript:alert(1)", "http://example.com", "data:text/html,x", "/dashboard/../admin", "//evil.com", "/dashboard//evil.com", "https://a.com/x y", 'https://a.com/"x', "/settings", 42, null]) {
      expect(cleanResourceUrl(bad), String(bad)).toBeNull();
    }
  });
  it("a title is trimmed, 1-120 characters", () => {
    expect(cleanTitle("  Price   objections ")).toBe("Price objections");
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle("x".repeat(121))).toBeNull();
  });
  it("only elements of the phone & video rubric", () => {
    expect(isRemoteElement("disc.currentBill")).toBe(true);
    expect(isRemoteElement("disc.madeUp")).toBe(false);
  });
});

describe("the resources standing", () => {
  it("the latest row per resource decides; a removed one is gone; order is when each was first added", () => {
    const cur = currentResources([row(1, "a", "disc.currentBill"), row(2, "b", "disc.currentBill"), row(3, "a", "disc.currentBill", true), row(4, "c", "close.simple")]);
    expect(cur.map((r) => r.key)).toEqual(["b", "c"]);
  });
  it("a resource added again after removal stands, keeping its first date", () => {
    const cur = currentResources([row(1, "a", "disc.usage"), row(2, "a", "disc.usage", true), row(3, "a", "disc.usage")]);
    expect(cur).toEqual([expect.objectContaining({ key: "a", createdAt: "2026-11-11T00:00:00Z" })]);
  });
});

describe("the card on a call", () => {
  const resources = currentResources([row(1, "a", "disc.currentBill"), row(2, "b", "intro.who"), row(3, "c", "close.simple")]);
  it("missed first, then partly hit, in rubric order; hits, 'doesn't apply' and elements without resources never show", () => {
    const card = lowScoreResources(
      [
        { elementId: "intro.who", label: "Who and what", grade: "partial" },
        { elementId: "disc.currentBill", label: "Current bill", grade: "missed" },
        { elementId: "close.simple", label: "Simple close", grade: "hit" },
        { elementId: "disc.usage", label: "Internet usage", grade: "missed" },
        { elementId: "close.simple", label: "Simple close", grade: "na" },
      ],
      resources,
    );
    expect(card.map((c) => [c.elementId, c.grade])).toEqual([["disc.currentBill", "missed"], ["intro.who", "partial"]]);
  });
  it("no score on screen, no card", () => {
    expect(lowScoreResources([], resources)).toEqual([]);
  });
});

describe("0453: each resource belongs to one scorecard", () => {
  it("a row from before 0453 is the phone & video scorecard's; an in-person row needs an in-person element", () => {
    const rows = [row(1, "a", "disc.currentBill"), { ...row(2, "b", "intro.trucks"), rubric: "in_person" }, { ...row(3, "c", "intro.trucks"), rubric: "remote" }];
    expect(currentResources(rows).map((r) => `${r.rubric}:${r.elementId}`)).toEqual(["remote:disc.currentBill", "in_person:intro.trucks"]);
  });
  it("a call's card shows only its own scorecard's resources, even on an element id both share", () => {
    const res = currentResources([row(1, "phone", "intro.who"), { ...row(2, "door", "intro.who"), rubric: "in_person" }]);
    const missed = [{ elementId: "intro.who", label: "Who and what", grade: "missed" }];
    expect(lowScoreResources(missed, res, "remote")[0]!.resources.map((r) => r.key)).toEqual(["phone"]);
    expect(lowScoreResources(missed, res, "in_person")[0]!.resources.map((r) => r.key)).toEqual(["door"]);
    expect(lowScoreResources(missed, res)[0]!.resources.map((r) => r.key)).toEqual(["phone"]);
  });
});
