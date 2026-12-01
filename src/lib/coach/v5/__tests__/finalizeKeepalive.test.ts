import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { finalizeKeepalive, KEEPALIVE_MAX_BYTES } from "../useLiveCoaching";

/** Pre-Zoom review 2026-12-01: a keepalive fetch over 64 KiB is refused outright, so long calls never finalized. */
describe("finalizeKeepalive", () => {
  it("a short call's body uses keepalive", () => {
    expect(finalizeKeepalive(JSON.stringify({ segments: [{ speaker: "agent", text: "hi", seq: 0 }] }))).toBe(true);
  });
  it("a long call's body (past the browser's limit) does not", () => {
    expect(finalizeKeepalive("x".repeat(70_000))).toBe(false);
  });
  it("counts bytes, not characters: multi-byte text past the limit in bytes is refused", () => {
    const s = "é".repeat(Math.ceil(KEEPALIVE_MAX_BYTES / 2) + 10); // under the limit in characters, over it in bytes
    expect(s.length).toBeLessThan(KEEPALIVE_MAX_BYTES);
    expect(finalizeKeepalive(s)).toBe(false);
  });
});
