import { describe, it, expect, vi, afterEach } from "vitest";
import { readBackSent, dropHeld, heldNote, unsentLine, notSentLine } from "../sendReadBack";

/**
 * Sweep 2026-12-25: a send whose thread was never read before it (copiesBefore null) stayed "unknown" for good when the
 * same words were there, so a Try again could never settle it. With the moment of Send, a copy made since counts as this
 * send and copies all from before do not.
 */
afterEach(() => vi.unstubAllGlobals());
const thread = (msgs: unknown[]) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ messages: msgs }), { status: 200 })));
const press = Date.parse("2026-12-25T12:00:00Z");
const c = (createdAt?: string) => ({ authorType: "customer", body: "Hi", ...(createdAt ? { createdAt } : {}) });

describe("readBackSent with the moment of Send", () => {
  it("a copy made since the press is this send", async () => {
    thread([c("2026-12-20T00:00:00Z"), c("2026-12-25T12:00:05Z")]);
    expect((await readBackSent("c1", "t", "Hi", null, press)).kept).toBe(true);
  });
  it("copies all from before the press are not", async () => {
    thread([c("2026-12-20T00:00:00Z")]);
    expect((await readBackSent("c1", "t", "Hi", null, press)).kept).toBe(false);
  });
  it("a copy with no time is not known", async () => {
    thread([c()]);
    expect((await readBackSent("c1", "t", "Hi", null, press)).kept).toBeNull();
  });
  it("without the moment of Send a copy stays not known, as before", async () => {
    thread([c("2026-12-20T00:00:00Z")]);
    expect((await readBackSent("c1", "t", "Hi", null)).kept).toBeNull();
  });
});

describe("the held lines", () => {
  it("never ask to change the words", () => {
    for (const s of [heldNote("whole"), heldNote("start"), unsentLine(null), notSentLine()]) expect(s).not.toMatch(/change it|remove or change/);
    expect(unsentLine(false)).toBe("Couldn't send. Please try again.");
  });
  it("dropHeld removes only the held words", () => {
    expect(dropHeld("Hi", "Hi")).toBe("");
    expect(dropHeld("Hi\n\nMore", "Hi")).toBe("More");
    expect(dropHeld("Other", "Hi")).toBe("Other");
  });
});
