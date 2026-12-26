import { describe, it, expect } from "vitest";
import { draftRunKey } from "../draftRunKey";

/** Review round 47: the task panel's hold key carries every input of the server's claim key (taskSpawnRunKey). */
describe("draftRunKey", () => {
  const base = { contextType: "decision" as const, contextPayload: { decisionId: "d1" } };
  it("changes with what it is drawn from, the draft being refined and the change asked for", () => {
    const k = draftRunKey(base);
    expect(draftRunKey({ ...base, contextType: "chat_messages" })).not.toBe(k);
    expect(draftRunKey({ ...base, contextPayload: { decisionId: "d2" } })).not.toBe(k);
    const draft = { title: "t", description: "d", steps: [] };
    expect(draftRunKey({ ...base, previousTaskDraft: draft })).not.toBe(k);
    expect(draftRunKey({ ...base, previousTaskDraft: draft, adjustmentPrompt: "Shorter" })).not.toBe(draftRunKey({ ...base, previousTaskDraft: draft }));
    expect(draftRunKey({ ...base, adjustmentPrompt: "  " })).toBe(k);
    expect(draftRunKey({ ...base, contextPayload: { decisionId: "d1" } })).toBe(k);
  });
});
