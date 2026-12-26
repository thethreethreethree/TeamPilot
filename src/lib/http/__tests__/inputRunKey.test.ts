import { describe, it, expect } from "vitest";
import { inputRunKey } from "../inputRunKey";
import { draftRunKey } from "@/lib/taskSpawn/draftRunKey";

/** A screen's hold key for one paid run (review round 51): the same inputs give the same key, different ones do not. */
describe("inputRunKey", () => {
  it("same words, same key; spaces around a string do not matter, as the server trims", () => {
    expect(inputRunKey("reply", ["A", "B", 3])).toBe(inputRunKey("reply", ["  A ", "B\n", 3]));
  });
  it("different words, order, number, object member or prefix give a different key", () => {
    const k = inputRunKey("reply", ["A", "B", 3]);
    expect(inputRunKey("reply", ["A", "C", 3])).not.toBe(k);
    expect(inputRunKey("reply", ["B", "A", 3])).not.toBe(k);
    expect(inputRunKey("reply", ["A", "B", 4])).not.toBe(k);
    expect(inputRunKey("outside", ["A", "B", 3])).not.toBe(k);
    expect(inputRunKey("x", [{ a: 1 }])).not.toBe(inputRunKey("x", [{ a: 2 }]));
  });
  it("object member order does not matter", () => {
    expect(inputRunKey("x", [{ a: 1, b: 2 }])).toBe(inputRunKey("x", [{ b: 2, a: 1 }]));
  });
  it("is short whatever the input, and keeps the task panel's existing keys", () => {
    expect(inputRunKey("dissect", ["x".repeat(20000)]).length).toBeLessThan(40);
    expect(inputRunKey("dissect", ["x".repeat(20000)])).toMatch(/^dissect:\d+:[0-9a-z]+$/);
    const req = { contextType: "chat", contextPayload: { messages: [] }, adjustmentPrompt: "  shorter " } as never;
    expect(draftRunKey(req)).toBe(inputRunKey("draft", ["chat", { messages: [] }, null, "shorter"]));
  });
});
