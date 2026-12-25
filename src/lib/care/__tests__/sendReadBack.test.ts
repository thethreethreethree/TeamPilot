import { describe, it, expect, vi, afterEach } from "vitest";
import { readBackSent, restoreUnsent } from "../sendReadBack";

/**
 * Round 28: when the widget never read the thread before a send, the earlier copies of the same words are unknown, so a
 * copy found after the send may be an old one. It reads as unknown (null), never as kept; no copy at all is still not kept.
 */
const said = (id: string) => ({ id, authorType: "customer", body: "yes" });
const serve = (messages: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ messages }))));

afterEach(() => vi.unstubAllGlobals());

describe("readBackSent", () => {
  it("reads the named conversation with that conversation's session token (cross-exam round 29)", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ messages: [said("new")] })));
    vi.stubGlobal("fetch", f);
    await readBackSent("c2", "t2", "yes", 0);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![0]).toBe("/api/care/conversations/c2/messages");
    expect((f.mock.calls[0]![1]?.headers as Record<string, string>)["x-care-session"]).toBe("t2");
  });

  it("with the earlier count known, a new copy is kept and an old one is not", async () => {
    serve([said("old"), said("new")]);
    expect((await readBackSent("c1", "t1", "yes", 1)).kept).toBe(true);
    serve([said("old")]);
    expect((await readBackSent("c1", "t1", "yes", 1)).kept).toBe(false);
  });

  it("with the earlier count unknown, a copy found is unknown, not kept", async () => {
    serve([said("old")]);
    const r = await readBackSent("c1", "t1", "yes", null);
    expect(r.kept).toBeNull();
    expect(r.messages).toHaveLength(1);
  });

  it("with the earlier count unknown, no copy at all is not kept", async () => {
    serve([]);
    expect((await readBackSent("c1", "t1", "yes", null)).kept).toBe(false);
  });
});

describe("restoreUnsent", () => {
  it("puts the words back in an empty box", () => {
    expect(restoreUnsent("", "First question")).toBe("First question");
    expect(restoreUnsent("  ", "First question")).toBe("First question");
  });
  it("keeps what was typed since Send, under the unsent words", () => {
    expect(restoreUnsent("Second thought", "First question")).toBe("First question\n\nSecond thought");
  });
});
