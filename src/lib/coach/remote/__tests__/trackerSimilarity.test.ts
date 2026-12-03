import { describe, it, expect } from "vitest";
import { contentWords, similarTrackers } from "../trackerSimilarity";

/** F11.2: the similar-tracker warning — same name, or most of the smaller tracker's content words shared. */
const live = [
  { id: "t1", name: "Competitors", phrases: ["spectrum", "xfinity"] },
  { id: "t2", name: "Locked in", phrases: ["We're locked into a contract until June", "our contract hasn't ended"] },
  { id: "t3", name: "Pricing talk", phrases: ["price", "how much", "cost"] },
];

describe("similarTrackers", () => {
  it("the same name, whatever the case, punctuation or plural, is similar", () => {
    expect(similarTrackers({ name: "competitor!", phrases: [] }, live).map((x) => x.id)).toEqual(["t1"]);
  });
  it("a question about the same contract is similar to the examples tracker", () => {
    const s = similarTrackers({ name: "Contract lock-in", phrases: ["Did the customer say they're locked into a contract?"] }, live);
    expect(s[0]?.id).toBe("t2");
  });
  it("an unrelated tracker isn't, and one shared word isn't enough", () => {
    expect(similarTrackers({ name: "Next steps", phrases: ["follow up", "send over the proposal"] }, live)).toEqual([]);
    expect(similarTrackers({ name: "Price", phrases: [] }, live)).toEqual([]); // one content word: too little to judge
  });
  it("content words drop the little words and plurals", () => {
    expect([...contentWords("Did the customers mention our prices and locked contracts?")]).toEqual(["price", "lock", "contract"]);
  });
});
