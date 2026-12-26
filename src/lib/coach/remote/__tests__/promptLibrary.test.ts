import { describe, it, expect } from "vitest";
import { PROMPT_LIBRARY, promptGroups } from "../promptLibrary";

describe("prompt library", () => {
  it("every prompt fits the box it fills (pipeline route: 3-1000, call route: 3-2000)", () => {
    for (const p of PROMPT_LIBRARY.pipeline) expect(p.text.length).toBeLessThanOrEqual(1000);
    for (const p of PROMPT_LIBRARY.call) expect(p.text.length).toBeLessThanOrEqual(2000);
    for (const p of [...PROMPT_LIBRARY.pipeline, ...PROMPT_LIBRARY.call]) expect(p.text.length).toBeGreaterThanOrEqual(3);
  });
  it("ids are unique across both boxes", () => {
    const ids = [...PROMPT_LIBRARY.pipeline, ...PROMPT_LIBRARY.call].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("groups keep their first-seen order and hold every prompt", () => {
    const g = promptGroups("call");
    expect(g.map((x) => x.group)).toEqual(["Coach me", "Read the buyer", "After the call"]);
    expect(g.flatMap((x) => x.prompts).length).toBe(PROMPT_LIBRARY.call.length);
  });
  it("call prompts don't promise data the call box doesn't have (no CRM, email or other deals)", () => {
    for (const p of PROMPT_LIBRARY.call) expect(p.text).not.toMatch(/\b(CRM|email thread|other deals|all deals)\b/i);
  });
  it("C-AI-54: account prompts fit the accounts box, group as growth then prospecting, and ids stay unique", () => {
    for (const p of PROMPT_LIBRARY.accounts) expect(p.text.length).toBeLessThanOrEqual(1000);
    expect(promptGroups("accounts").map((g) => g.group)).toEqual(["Account growth", "Prospecting"]);
    const ids = [...PROMPT_LIBRARY.pipeline, ...PROMPT_LIBRARY.call, ...PROMPT_LIBRARY.accounts].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("account prompts ask only what the accounts box holds — no transcripts, products or quotes", () => {
    for (const p of PROMPT_LIBRARY.accounts) expect(p.text).not.toMatch(/\b(quote|transcript|said|bought|product|email thread)\b/i);
  });
  it("C-AI-51/52/56/57: business case, follow-up touches, action plan, customer words and clean-up prompts are in their boxes", () => {
    const ids = (scope: "call" | "pipeline") => PROMPT_LIBRARY[scope].map((p) => p.id);
    expect(ids("call")).toEqual(expect.arrayContaining(["c-business-case", "c-touches", "c-plan", "c-voice"]));
    expect(ids("pipeline")).toEqual(expect.arrayContaining(["p-asks", "p-hygiene", "p-dates"]));
    expect(promptGroups("pipeline").map((g) => g.group)).toEqual(["This week", "Patterns", "Clean-up", "Report"]);
    // A prompt that asks for a number the customer never gave must say so rather than estimate.
    expect(PROMPT_LIBRARY.call.find((p) => p.id === "c-business-case")!.text).toMatch(/don't estimate/);
  });
  it("C-AI-15: the calls box builds sales content, quoted from the calls, ids unique across every box", () => {
    for (const p of PROMPT_LIBRARY.calls) {
      expect(p.text.length).toBeLessThanOrEqual(2000);
      expect(p.text).toMatch(/quot/i);
      expect(p.text).not.toMatch(/\b(CRM|email thread|all deals)\b/i);
    }
    expect(promptGroups("calls").map((g) => g.group)).toEqual(["Build from these calls", "Across these calls"]);
    expect(PROMPT_LIBRARY.calls.map((p) => p.id)).toEqual(expect.arrayContaining(["s-objections", "s-talk-track", "s-questions", "s-faq"]));
    const ids = Object.values(PROMPT_LIBRARY).flat().map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("C-ACCT-11: the handover brief asks for the account story from the calls, quoted, and an honest unknown, never usage or tickets", () => {
    const h = PROMPT_LIBRARY.calls.find((p) => p.id === "s-handover")!;
    expect(h.group).toBe("Across these calls");
    expect(h.title).toBe("Handover brief for customer success");
    for (const part of [/what they are buying and why/, /who is involved and their role/, /what we promised them/, /risks still open/, /agreed next steps/, /Quote each point with its call/, /unknown rather than filling it in/]) expect(h.text).toMatch(part);
    expect(h.text).not.toMatch(/\b(usage|ticket|support case|CRM)\b/i);
  });
});
