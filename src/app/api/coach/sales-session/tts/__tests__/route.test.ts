import { describe, it, expect, vi, beforeEach } from "vitest";

/** Spoken coach cues (review 2026-12-15): asked for at the fixed bitrate and metered on the caller's company. */
const synthesizeSpeechStream = vi.fn();
const recordSttUsage = vi.fn(async (_a: unknown) => {});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
const tenant = vi.hoisted(() => ({ row: { sales_coach_voice_id: "v1" } as Record<string, unknown> | null, error: null as null | { message: string } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => { const b: Record<string, unknown> = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: tenant.row, error: tenant.error }) }; return b; } }),
}));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ synthesizeSpeechStream: (a: unknown) => synthesizeSpeechStream(a) }));
vi.mock("@/lib/llm/usageLedger", () => ({ recordSttUsage: (a: unknown) => recordSttUsage(a) }));
import { POST } from "../route";

beforeEach(() => {
  tenant.row = { sales_coach_voice_id: "v1" };
  tenant.error = null;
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

/**
 * Cross-exam round 43 (D5): any voice id up to 64 characters reached the paid speech service. A named voice must be a
 * curated one, or one this company already has set (the Settings preview of "Follow C.A.R.E" names the C.A.R.E voice).
 */
describe("POST /api/coach/sales-session/tts — which voice may be named", () => {
  const say = (voiceId?: string) =>
    POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(voiceId ? { text: "Hi", voiceId } : { text: "Hi" }) }) as never);
  const stream = () => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); c.close(); } });

  it("a curated voice is spoken", async () => {
    synthesizeSpeechStream.mockResolvedValue(stream());
    const res = await say("21m00Tcm4TlvDq8ikWAM");
    expect(res.status).toBe(200);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "21m00Tcm4TlvDq8ikWAM" });
  });

  it("the company's own C.A.R.E voice may be previewed", async () => {
    tenant.row = { sales_coach_voice_id: null, voice_id: "customCareVoice01" };
    synthesizeSpeechStream.mockResolvedValue(stream());
    const res = await say("customCareVoice01");
    expect(res.status).toBe(200);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "customCareVoice01" });
  });

  it("any other voice is refused in words, and nothing is paid for", async () => {
    const res = await say("someoneElsesVoice");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("That voice isn't one you can choose.");
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
  });

  it("a settings read that fails refuses an uncurated voice rather than speak it", async () => {
    tenant.error = { message: "db down" };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await say("customCareVoice01");
    err.mockRestore();
    expect(res.status).toBe(503);
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
  });

  // Review round 45 (mutation survivors). A failed settings read only refuses a voice that needs the settings to be
  // checked: with no voice named, the cue is still spoken (in the service's default voice) rather than refused.
  it("a settings read that fails with no voice named still speaks the cue, in the default voice", async () => {
    tenant.error = { message: "db down" };
    tenant.row = null;
    synthesizeSpeechStream.mockResolvedValue(stream());
    const res = await say();
    expect(res.status).toBe(200);
    expect(synthesizeSpeechStream).toHaveBeenCalledTimes(1);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: null });
  });

  it("with no voice named, the coach's own voice is used before the C.A.R.E voice", async () => {
    tenant.row = { sales_coach_voice_id: "coachVoice01", voice_id: "careVoice01" };
    synthesizeSpeechStream.mockResolvedValue(stream());
    const res = await say();
    expect(res.status).toBe(200);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "coachVoice01" });
  });
});

