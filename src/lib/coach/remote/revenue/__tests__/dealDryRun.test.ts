import { describe, it, expect } from "vitest";
import { buildDryRun, scrubNames, PERSONA_MAX, SITUATION_MAX, FOCUS_MAX } from "../dealDryRun";

/**
 * Practice an upcoming call (Phase 14c; Gong F17.12): built from the deal's stage, people by role and brief; no name,
 * email, link or long number reaches the roleplay; within the roleplay route's limits.
 */
const pt = (text: string) => ({ text, cites: [] });
const brief = {
  standing: "Dana Reyes at Acme Fiber Co is comparing us with their cable plan.",
  happened: [pt("Demo went well")],
  risks: [pt("Dana worries the install will take a week"), pt("Acme's CFO wants the price in writing: dana@acme.com")],
  next: [pt("Confirm the install date with Dana"), pt("Send pricing")],
};
const deal = { name: "Dana Reyes", organization: "Acme Fiber Co", stageLabel: "Proposal", nextCallDate: "2026-12-03" };
const contacts = [
  { name: "Lee Park", title: "Office manager", role: "user" },
  { name: "Dana Reyes", title: "VP Operations", role: "decision_maker" },
];

describe("a practice of the deal's next call", () => {
  const run = buildDryRun({ deal, contacts, brief });
  it("names, emails and the company's name never reach it", () => {
    const all = `${run.title} ${run.persona} ${run.situation} ${run.focus}`;
    for (const bad of ["Dana", "Reyes", "Acme", "Lee", "Park", "dana@acme.com"]) expect(all, bad).not.toContain(bad);
  });
  it("the persona is the people by role and title, decision maker first, and the stage", () => {
    expect(run.persona).toBe("On the call: the decision maker (VP Operations); someone who'd use it day to day (Office manager). The deal is at Proposal. They remember what was said on the earlier calls.");
  });
  it("the situation carries the next call, where it stands, the risks and what to move forward", () => {
    expect(run.situation).toContain("booked for 2026-12-03");
    expect(run.situation).toContain("Where it stands: the customer at their company is comparing us");
    expect(run.situation).toContain("What worries them: the customer worries the install will take a week");
    expect(run.situation).toContain("What this call should move forward: Confirm the install date with the customer; Send pricing.");
    expect(run.focus).toBe("Confirm the install date with the customer");
  });
  it("within the roleplay route's limits", () => {
    const long = buildDryRun({ deal, contacts, brief: { ...brief, standing: "x ".repeat(800), risks: [pt("y ".repeat(400))] } });
    expect(long.persona.length).toBeLessThanOrEqual(PERSONA_MAX);
    expect(long.situation.length).toBeLessThanOrEqual(SITUATION_MAX);
    expect(long.focus.length).toBeLessThanOrEqual(FOCUS_MAX);
  });
  it("offers everyone on the call or one person alone, by role and title, never by name (C-ENAB-21)", () => {
    expect(run.personas).toEqual([
      { label: "Everyone on the call", persona: run.persona },
      { label: "The decision maker (VP Operations)", persona: "On the call: the decision maker (VP Operations), alone. The deal is at Proposal. They remember what was said on the earlier calls." },
      { label: "Someone who'd use it day to day (Office manager)", persona: "On the call: someone who'd use it day to day (Office manager), alone. The deal is at Proposal. They remember what was said on the earlier calls." },
    ]);
    const all = JSON.stringify(run.personas);
    for (const bad of ["Dana", "Reyes", "Acme", "Lee", "Park"]) expect(all, bad).not.toContain(bad);
    for (const p of buildDryRun({ deal, contacts: contacts.map((c) => ({ ...c, title: "t ".repeat(200) })), brief }).personas) expect(p.persona.length).toBeLessThanOrEqual(PERSONA_MAX);
  });
  it("offers no choice with fewer than two people", () => {
    expect(buildDryRun({ deal, contacts: contacts.slice(0, 1), brief }).personas).toEqual([]);
  });
  it("without a brief or people it still makes a practice, and says so", () => {
    const bare = buildDryRun({ deal: { name: null, organization: null, stageLabel: null, nextCallDate: null }, contacts: [], brief: null });
    expect(bare.persona).toBe("The customer you're meeting next. They remember what was said on the earlier calls.");
    expect(bare.situation).toContain("no brief for this deal yet");
    expect(bare.focus).toBe("Moving the deal to its next step");
  });
});

describe("scrubbing names", () => {
  it("whole words only, any case; longest name first", () => {
    expect(scrubNames("ACME fiber co and Acmeville", [{ name: "Acme Fiber Co", as: "their company", kind: "company" }])).toBe("their company and Acmeville");
  });
  it("a short name part is scrubbed too (\"Mr. Wu\", \"Li\") — 14c review", () => {
    expect(scrubNames("Mr. Wu wants pricing; Li agreed", [{ name: "Wu Li", as: "the customer", kind: "person" }])).toBe("Mr. the customer wants pricing; the customer agreed");
  });
  it("a company's words aren't scrubbed alone, only its full name (a fiber team's brief keeps the word fiber)", () => {
    expect(scrubNames("Acme Fiber Co is worried the fiber install takes a week", [{ name: "Acme Fiber Co", as: "their company", kind: "company" }])).toBe("their company is worried the fiber install takes a week");
  });
  it("a person's name part that is an everyday word stays as a word; the full name still goes", () => {
    expect(scrubNames("Will Price said the price will drop", [{ name: "Will Price", as: "the customer", kind: "person" }])).toBe("the customer said the price will drop");
  });
  it("phone numbers and links go too", () => {
    expect(scrubNames("call 555 123 4567 or https://x.io/a", [])).toBe("call [removed] or [removed]");
  });
});

describe("a company's first word (14c review)", () => {
  it("goes when it's a distinctive word; stays when it's an everyday or business word", () => {
    expect(scrubNames("Acme's CFO wants it in writing", [{ name: "Acme Fiber Co", as: "their company", kind: "company" }])).toBe("their company's CFO wants it in writing");
    expect(scrubNames("first they asked about fiber", [{ name: "First Fiber LLC", as: "their company", kind: "company" }])).toBe("first they asked about fiber");
  });
});
