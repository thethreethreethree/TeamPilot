import { describe, it, expect, vi } from "vitest";
import { sendUntilStoredTellingRemoved } from "../chunkRetry";

/**
 * Supervisor round 67: a chunk refused because the call's recording was deleted (410) tells the recorder, which tells the
 * rep once, and is not retried; any other answer tells nothing.
 */
const answer = (status: number) => new Response(null, { status });
const noWait = async () => {};

describe("sendUntilStoredTellingRemoved", () => {
  it("a 410 calls onRemoved once and is not retried", async () => {
    const send = vi.fn(async () => answer(410));
    const onRemoved = vi.fn();
    expect(await sendUntilStoredTellingRemoved(send, onRemoved, noWait)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });
  it("a stored chunk, or a retried failure that lands, never calls it", async () => {
    const answers = [answer(503), answer(200)];
    const send = vi.fn(async () => answers.shift()!);
    const onRemoved = vi.fn();
    expect(await sendUntilStoredTellingRemoved(send, onRemoved, noWait)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(onRemoved).not.toHaveBeenCalled();
  });
  it("another refusal (409, the six-hour cap) is not a deleted recording", async () => {
    const onRemoved = vi.fn();
    expect(await sendUntilStoredTellingRemoved(async () => answer(409), onRemoved, noWait)).toBe(false);
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
