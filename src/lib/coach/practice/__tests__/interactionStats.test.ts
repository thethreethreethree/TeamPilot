import { describe, it, expect } from "vitest";
import { interactionStats, MONOLOGUE_WORDS } from "../interactionStats";

const rep = (text: string) => ({ role: "rep" as const, text });
const pro = (text: string) => ({ role: "prospect" as const, text });
const w = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("interactionStats (C-ENAB-17)", () => {
  it("counts words, the rep's share, and calls it balanced within 10 points of 50%", () => {
    const s = interactionStats([rep(w(10)), pro(w(10))]);
    expect([s.repWords, s.prospectWords, s.repSharePct, s.talk]).toEqual([10, 10, 50, "balanced"]);
    expect(interactionStats([rep(w(60)), pro(w(40))]).talk).toBe("balanced");
    expect(interactionStats([rep(w(61)), pro(w(39))]).talk).toBe("talked_more");
    expect(interactionStats([rep(w(39)), pro(w(61))]).talk).toBe("listened_more");
  });
  it("counts each question, and the share of turns that asked one", () => {
    const s = interactionStats([rep("Is it the price? Or the timing?"), pro("Both."), rep("Got it."), pro("Hm.")]);
    expect(s.questions).toBe(2);
    expect(s.questionTurnShare).toBe(0.5);
    expect(interactionStats([rep("Really??")]).questions).toBe(1);
  });
  it("flags a monologue at the threshold", () => {
    expect(interactionStats([rep(w(MONOLOGUE_WORDS - 1))]).monologue).toBe(false);
    expect(interactionStats([rep(w(MONOLOGUE_WORDS))]).monologue).toBe(true);
  });
  it("an empty practice has no share and no verdict, not a zero", () => {
    const s = interactionStats([]);
    expect([s.repSharePct, s.talk, s.questionTurnShare]).toEqual([null, null, null]);
  });
});
