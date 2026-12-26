import { describe, it, expect } from "vitest";
import { scheduleProposeRunKey, taskSpawnRunKey } from "../workRunKeys";

/**
 * The run claim's keys (review round 47): every input that makes a run distinct is in its key, so a key that drops one
 * would hold a different request behind another's claim (and two presses of it would share a claim they should not).
 */
describe("workRunKeys", () => {
  it("a schedule reading's key changes with the text, the header row and the Context line", () => {
    const base = scheduleProposeRunKey("u1", { csv: "NAME,AUG 16" });
    expect(scheduleProposeRunKey("u1", { csv: "NAME,AUG 17" })).not.toBe(base);
    expect(scheduleProposeRunKey("u1", { csv: "NAME,AUG 16", headerRowIndex: 1 })).not.toBe(base);
    expect(scheduleProposeRunKey("u1", { csv: "NAME,AUG 16", headerRowIndex: 1 })).not.toBe(scheduleProposeRunKey("u1", { csv: "NAME,AUG 16", headerRowIndex: 2 }));
    expect(scheduleProposeRunKey("u1", { csv: "NAME,AUG 16", contextHint: "AUGUST 2026" })).not.toBe(base);
    expect(scheduleProposeRunKey("u2", { csv: "NAME,AUG 16" })).not.toBe(base);
    expect(scheduleProposeRunKey("u1", { csv: "NAME,AUG 16", contextHint: "  " })).toBe(base);
  });
  it("a task draft's key changes with what it is drawn from, the draft being refined and the change asked for", () => {
    const run = { contextType: "chat", contextPayload: { messages: ["a"] } };
    const base = taskSpawnRunKey("u1", run);
    expect(taskSpawnRunKey("u1", { ...run, contextType: "meeting" })).not.toBe(base);
    expect(taskSpawnRunKey("u1", { ...run, contextPayload: { messages: ["b"] } })).not.toBe(base);
    expect(taskSpawnRunKey("u1", { ...run, previousTaskDraft: { title: "x" } })).not.toBe(base);
    expect(taskSpawnRunKey("u1", { ...run, previousTaskDraft: { title: "x" } })).not.toBe(taskSpawnRunKey("u1", { ...run, previousTaskDraft: { title: "y" } }));
    expect(taskSpawnRunKey("u1", { ...run, adjustmentPrompt: "shorter" })).not.toBe(base);
    expect(taskSpawnRunKey("u1", { ...run, adjustmentPrompt: "  " })).toBe(base);
  });
  it("keys stay within once_claims' 200 characters and hold no words", () => {
    const k = scheduleProposeRunKey("00000000-0000-0000-0000-000000000000", { csv: "ALICE,secret".repeat(1000) });
    expect(k.length).toBeLessThanOrEqual(200);
    expect(k).not.toContain("ALICE");
  });
});
