import { describe, it, expect, vi, beforeEach } from "vitest";

/** Spoken coach cues (review 2026-12-15): asked for at the fixed bitrate and metered on the caller's company. */
const synthesizeSpeechStream = vi.fn();
const recordSttUsage = vi.fn(async (_a: unknown) => {});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => { const b: Record<string, unknown> = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: { sales_coach_voice_id: "v1" } }) }; return b; } }),
}));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ synthesizeSpeechStream: (a: unknown) => synthesizeSpeechStream(a) }));
vi.mock("@/lib/llm/usageLedger", () => ({ recordSttUsage: (a: unknown) => recordSttUsage(a) }));
import { POST } from "../route";

beforeEach(() => {
  synthesizeSpeechStream.mockReset();
  recordSttUsage.mockClear();
});

describe("POST /api/coach/sales-session/tts", () => {
  it("voices the cue at the fixed bitrate and meters it on the company once played", async () => {
    synthesizeSpeechStream.mockResolvedValue(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(8_000)); c.close(); } }));
    const res = await POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Ask about their timeline." }) }) as never);
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(8_000);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "v1", outputFormat: "mp3_44100_128" });
    expect(recordSttUsage.mock.calls[0]![0]).toMatchObject({ audioSeconds: 0.5, attribution: { engine: "live_sales_cue_voice", companyId: "c1" } });
  });
});
