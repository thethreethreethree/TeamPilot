import { recordSttUsage } from "@/lib/llm/usageLedger";
import type { LlmAttribution } from "@/lib/llm/types";

/**
 * Spoken audio on the AI usage ledger (ai_usage.audio_seconds, 0272; the meter 0403). Text-to-speech was never metered
 * (review 2026-12-15): coach cues and Care voice replies cost per character but left no row, so a company's AI usage
 * under-counted its voice. Each caller asks for the audio at a fixed bitrate (TTS_FORMAT), so its length is its byte
 * count over TTS_BYTES_PER_SECOND — measured from what was actually returned, not estimated from the text.
 *
 * meteredSpeech passes the stream through unchanged (no buffering, so playback still starts at the first byte) and
 * writes one row when it ends. A listener that leaves before the end is not counted for the unread rest.
 */
export const TTS_FORMAT = "mp3_44100_128";
export const TTS_BYTES_PER_SECOND = 128_000 / 8;
export const TTS_MODEL = "eleven_flash_v2_5";

export const speechSeconds = (bytes: number): number => bytes / TTS_BYTES_PER_SECOND;

export function meteredSpeech(stream: ReadableStream<Uint8Array>, attribution: LlmAttribution): ReadableStream<Uint8Array> {
  let bytes = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        controller.enqueue(chunk);
      },
      async flush() {
        await recordSttUsage({ provider: "elevenlabs", model: TTS_MODEL, audioSeconds: speechSeconds(bytes), attribution });
      },
    }),
  );
}
