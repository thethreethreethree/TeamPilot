import { describe, it, expect, vi } from "vitest";
import { CHUNK_RETRY_MS, chunkRetryWorth, sendUntilStored } from "../chunkRetry";

/** Supervisor round 65: a live call's chunk is sent until it lands while the answer could change, and not otherwise. */
const res = (status: number) => new Response("{}", { status });

describe("sendUntilStored", () => {
  it("lands on the first try without waiting", async () => {
    const wait = vi.fn(async () => {});
    expect(await sendUntilStored(async () => res(201), wait)).toBe(true);
    expect(wait).not.toHaveBeenCalled();
  });
  it.each([[null], [500], [502], [503], [401], [408], [429]])("tries again after %s, with the growing waits in order", async (first) => {
    const waits: number[] = [];
    let n = 0;
    const send = async () => {
      n += 1;
      if (n === 1) { if (first === null) throw new TypeError("offline"); return res(first); }
      return n < 4 ? res(503) : res(201);
    };
    expect(await sendUntilStored(send, async (ms) => { waits.push(ms); })).toBe(true);
    expect(n).toBe(4);
    expect(waits).toEqual(CHUNK_RETRY_MS.slice(0, 3));
  });
  it.each([[400], [403], [404], [409], [410], [413]])("a %s won't change, so it is not sent again", async (status) => {
    const send = vi.fn(async () => res(status));
    const wait = vi.fn(async () => {});
    expect(await sendUntilStored(send, wait)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
  it("gives up after the whole schedule, about ten minutes of waits", async () => {
    const send = vi.fn(async () => res(503));
    const waits: number[] = [];
    expect(await sendUntilStored(send, async (ms) => { waits.push(ms); })).toBe(false);
    expect(send).toHaveBeenCalledTimes(CHUNK_RETRY_MS.length + 1);
    expect(waits).toEqual([...CHUNK_RETRY_MS]);
    const total = waits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(9 * 60_000);
    expect(total).toBeLessThanOrEqual(11 * 60_000);
  });
  it("the default wait is a real timer", async () => {
    vi.useFakeTimers();
    let n = 0;
    const p = sendUntilStored(async () => (++n === 1 ? res(503) : res(201)));
    await vi.advanceTimersByTimeAsync(1_499);
    expect(n).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await p).toBe(true);
    expect(n).toBe(2);
    vi.useRealTimers();
  });
});

describe("chunkRetryWorth", () => {
  it("is worth it for no answer, server errors, timeouts and too many requests only", () => {
    expect([null, 500, 599, 401, 408, 429].map(chunkRetryWorth)).toEqual([true, true, true, true, true, true]);
    expect([200, 201, 400, 403, 404, 409, 410, 413, 422].map(chunkRetryWorth).some(Boolean)).toBe(false);
  });
});
