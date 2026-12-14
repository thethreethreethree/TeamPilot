import { describe, it, expect, vi, beforeEach } from "vitest";

/** Spoken audio on the AI usage ledger (review 2026-12-15): the stream passes through unchanged and one row records its
 *  length, measured from the bytes at the fixed bitrate. */
const recordSttUsage = vi.fn(async (_a: unknown) => {});
vi.mock("@/lib/llm/usageLedger", () => ({ recordSttUsage: (a: unknown) => recordSttUsage(a) }));
import { meteredSpeech, speechSeconds, TTS_BYTES_PER_SECOND } from "../meterSpeech";

const source = (...chunks: number[]) =>
  new ReadableStream<Uint8Array>({ start(c) { for (const n of chunks) c.enqueue(new Uint8Array(n).fill(7)); c.close(); } });

beforeEach(() => recordSttUsage.mockClear());

describe("meteredSpeech", () => {
  it("passes every byte through and records the length once, at the end", async () => {
    const out = new Uint8Array(await new Response(meteredSpeech(source(16_000, 8_000), { engine: "care_voice_reply", companyId: "c1" })).arrayBuffer());
    expect(out.byteLength).toBe(24_000);
    expect(out.every((b) => b === 7)).toBe(true);
    expect(recordSttUsage).toHaveBeenCalledTimes(1);
    expect(recordSttUsage.mock.calls[0]![0]).toMatchObject({ provider: "elevenlabs", audioSeconds: 1.5, attribution: { engine: "care_voice_reply", companyId: "c1" } });
  });
  it("records nothing until the stream has been read to the end", async () => {
    const reader = meteredSpeech(source(16_000), { engine: "live_sales_cue_voice", companyId: "c1" }).getReader();
    await reader.read();
    expect(recordSttUsage).not.toHaveBeenCalled();
    await reader.read();
    expect(recordSttUsage).toHaveBeenCalledTimes(1);
  });
  it("seconds are bytes over the fixed bitrate", () => {
    expect(TTS_BYTES_PER_SECOND).toBe(16_000);
    expect(speechSeconds(48_000)).toBe(3);
  });
});
