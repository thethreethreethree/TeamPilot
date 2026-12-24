import { describe, it, expect, vi, beforeEach } from "vitest";
import { getJson, ServerSaid, SIGNED_OUT } from "../getJson";

/** 2026-11-23: a finance read that failed must not reach the page as data. */
const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("getJson", () => {
  it("returns the body of a good answer, empty lists included", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ bills: [] }) });
    expect(await getJson("/api/finance/ap/bills")).toEqual({ bills: [] });
  });
  it("throws on a non-OK answer", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: "Could not load this right now." }) });
    await expect(getJson("/api/finance/ap/bills")).rejects.toThrow(/could not load/i);
  });
  it("throws on an error body even with 200, and on a body that isn't JSON", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ error: "nope" }) });
    await expect(getJson("/x")).rejects.toThrow("nope");
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => { throw new SyntaxError("<html>"); } });
    await expect(getJson("/x")).rejects.toThrow(/answered 200/);
  });
  it("marks a failure the route explained in its own sentence, and only that one", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ error: "You do not have access to this." }) });
    await expect(getJson("/x")).rejects.toBeInstanceOf(ServerSaid);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) });
    const bare = await getJson("/x").catch((e: unknown) => e);
    expect(bare).toBeInstanceOf(Error);
    expect(bare).not.toBeInstanceOf(ServerSaid);
  });
  it("a signed-out read says to sign in again whatever the route said, but the MFA step keeps its sentence (supervisor round 6)", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) });
    const out = await getJson("/x").catch((e: unknown) => e);
    expect(out).toBeInstanceOf(ServerSaid);
    expect((out as Error).message).toBe(SIGNED_OUT);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => { throw new SyntaxError("<html>"); } });
    await expect(getJson("/x")).rejects.toThrow(SIGNED_OUT);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: "Enter the code from your authenticator app to continue.", mfa: true }) });
    await expect(getJson("/x")).rejects.toThrow("Enter the code from your authenticator app to continue.");
  });

  it("passes a request option on only when one is given", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ groups: [] }) });
    await getJson("/a");
    await getJson("/b", { cache: "no-store" });
    expect(fetchMock.mock.calls[0]).toEqual(["/a"]);
    expect(fetchMock.mock.calls[1]).toEqual(["/b", { cache: "no-store" }]);
  });

});
