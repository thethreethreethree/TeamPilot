import { describe, it, expect } from "vitest";
import { answerIn, askSearchTerm, askTitle, findLostChat, savedFor } from "../askLost";

/** Gong builder 4: telling a lost Ask's own saved copy from every other saved question. */
const Q = "  What does Dana care about most?  ";
const mine = { id: "new", title: askTitle(Q), sessionIds: ["s1"] };

describe("askLost", () => {
  it("allowed: a new copy with the same title on asked calls is found; the answer is the coach's reply to it", () => {
    expect(findLostChat(Q, ["s1", "s2"], new Set(["old"]), [{ id: "old", title: askTitle(Q), sessionIds: ["s1"] }, mine])).toEqual({ chat: mine, unclear: false });
    expect(findLostChat(Q, ["s1"], null, [mine])).toEqual({ chat: mine, unclear: true });
    expect(answerIn([{ role: "user", content: "Q?" }, { role: "coach", content: "a" }, { role: "user", content: Q.trim() }, { role: "coach", content: "b" }], Q)?.content).toBe("b");
    expect(askTitle("x".repeat(130))).toHaveLength(120);
    expect(askSearchTerm(` ${"y".repeat(120)} `)).toHaveLength(100);
  });
  it("refused: a copy known before the press, on a call not asked, or with another title is not it; no reply is null", () => {
    expect(findLostChat(Q, ["s1"], savedFor(Q, [mine]), [mine])).toBeNull();
    expect(findLostChat(Q, ["s2"], new Set(), [mine])).toBeNull();
    expect(findLostChat("Who decides?", ["s1"], new Set(), [mine])).toBeNull();
    expect(findLostChat(Q, ["s1"], new Set(), [{ ...mine, sessionIds: [] }])).toBeNull();
    expect(answerIn([{ role: "user", content: Q.trim() }], Q)).toBeNull();
  });
});
