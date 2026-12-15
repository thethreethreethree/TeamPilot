import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DissectBody } from "../dissectBody";

/**
 * The Sales Coach extension (extension-sales/) against the dissect route (2026-12-15): the worker forwards
 * `lastSpeaker` with every tool call, and a strict body that refused it turned Prospect Intel into an error on the
 * sites where the page reader knows who spoke last.
 */
const background = readFileSync(join(process.cwd(), "extension-sales", "background.js"), "utf8");

describe("Sales Coach extension ↔ dissect route", () => {
  it("the worker still forwards lastSpeaker on every tool call (the case the body must accept)", () => {
    const relay = background.slice(background.indexOf('message?.type === "sales-tool"'));
    expect(relay).toMatch(/payload\.lastSpeaker = message\.lastSpeaker;/);
  });

  it("a Prospect Intel body with a known last speaker is accepted", () => {
    expect(DissectBody.safeParse({ conversation: "Hi, is the plan still on?", lastSpeaker: "customer" }).success).toBe(true);
    expect(DissectBody.safeParse({ conversation: "Hi", lastSpeaker: "agent" }).success).toBe(true);
    expect(DissectBody.safeParse({ conversation: "Hi" }).success).toBe(true);
  });

  it("still refuses anything else", () => {
    expect(DissectBody.safeParse({ conversation: "Hi", guidance: "x" }).success).toBe(false);
    expect(DissectBody.safeParse({ conversation: "Hi", lastSpeaker: "bot" }).success).toBe(false);
    expect(DissectBody.safeParse({ conversation: "" }).success).toBe(false);
  });
});
