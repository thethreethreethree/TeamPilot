import { describe, it, expect } from "vitest";
import { REQUEST_PATTERNS, REQUEST_PREFILTER, requestCategory, type RequestCategory } from "@/lib/coach/remote/requestPhrases";

const asks: Array<[string, RequestCategory]> = [
  ["I wish it could pull in our Outlook calendar.", "wish"],
  ["Honestly I wish you guys had a mobile app.", "wish"],
  ["It would be great if the report showed each week.", "wish"],
  ["I’d love it if we could export to Excel.", "wish"],
  ["Does it integrate with Salesforce at all?", "capability"],
  ["Can your system send a text reminder?", "capability"],
  ["Is there a way to share this with my manager?", "capability"],
  ["Do you support single sign on?", "capability"],
  ["Are there plans to add Spanish?", "roadmap"],
  ["Is that on your roadmap for next year?", "roadmap"],
  ["Do you plan to support QuickBooks?", "roadmap"],
  ["We really need it to work offline in the field.", "need"],
  ["The one thing that's missing is a team view.", "need"],
];

const notAsks = [
  "I wish you a happy holiday.",
  "Do you have time on Thursday?",
  "Can it wait until next week?",
  "Okay.",
  "We need to talk to my partner first.",
  "Is there a discount for paying yearly?",
];

describe("requestCategory", () => {
  it.each(asks)("reads %s as an ask", (line, cat) => {
    expect(requestCategory(line)).toBe(cat);
  });
  it.each(notAsks)("does not read %s as an ask", (line) => {
    expect(requestCategory(line)).toBeNull();
  });
  it("ignores empty and very short lines", () => {
    expect(requestCategory(null)).toBeNull();
    expect(requestCategory("Roadmap?")).toBeNull();
  });
});

describe("REQUEST_PREFILTER", () => {
  // The database reads only lines the prefilter lets through: every ask the categories match must pass it, or a real
  // request would never be read.
  const pre = new RegExp(REQUEST_PREFILTER, "i");
  it.each(asks)("lets %s through", (line) => {
    expect(pre.test(line.replace(/[‘’]/g, "'"))).toBe(true);
  });
  it("is plain words in an alternation, so Postgres reads it the same", () => {
    expect(REQUEST_PREFILTER).toMatch(/^[a-z' |]+$/);
  });
  it("has at least one pattern in every category", () => {
    for (const list of Object.values(REQUEST_PATTERNS)) expect(list.length).toBeGreaterThan(0);
  });
});
