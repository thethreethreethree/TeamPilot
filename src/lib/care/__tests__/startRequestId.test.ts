import { describe, expect, it } from "vitest";
import { START_ID_KEEP_MS, startIdFor, type KeptStartId } from "../startRequestId";

/** A kept start id is sent again only while the server can still find what it made (supervisor round 38). */
describe("startIdFor", () => {
  it("makes and keeps an id when none is kept", () => {
    const ref: { current: KeptStartId | null } = { current: null };
    const id = startIdFor(ref, 1000);
    expect(id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(ref.current).toEqual({ id, at: 1000 });
  });
  it("sends the kept id again while it is young", () => {
    const ref = { current: { id: "kept-id-123", at: 1000 } };
    expect(startIdFor(ref, 1000 + START_ID_KEEP_MS - 1)).toBe("kept-id-123");
  });
  it("drops a kept id once it is as old as the keep time, and keeps the new one", () => {
    const ref = { current: { id: "kept-id-123", at: 1000 } };
    const id = startIdFor(ref, 1000 + START_ID_KEEP_MS);
    expect(id).not.toBe("kept-id-123");
    expect(ref.current).toEqual({ id, at: 1000 + START_ID_KEEP_MS });
  });
  // Supervisor round 39, improve 1: the first start never arrived, the retry at 8.9 minutes made the conversation and its
  // answer was lost too; the press at 9.1 minutes must still send the same id.
  it("counts the keep from the last send", () => {
    const ref = { current: { id: "kept-id-123", at: 0 } };
    expect(startIdFor(ref, 8.9 * 60_000)).toBe("kept-id-123");
    expect(ref.current).toEqual({ id: "kept-id-123", at: 8.9 * 60_000 });
    expect(startIdFor(ref, 9.1 * 60_000)).toBe("kept-id-123");
  });
  it("keeps under the server's ten-minute window", () => {
    expect(START_ID_KEEP_MS).toBeLessThan(10 * 60_000);
  });
});
