import { describe, it, expect, vi, beforeEach } from "vitest";

/** Voice practice routes (0538, D9): the cap is checked before any paid call, and every paid second is metered under
 *  the engine the cap is counted from. */
const st: { allowance: Record<string, unknown> } = { allowance: { state: "ok", capMinutes: 10, usedSeconds: 0, setAt: null } };
const transcribeSpeech = vi.fn();
const synthesizeSpeechStream = vi.fn();
const recordSttUsage = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => ({ userId: "u1", companyId: "c1", isAdmin: false }) }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ transcribeSpeech: (a: unknown) => transcribeSpeech(a), synthesizeSpeechStream: (a: unknown) => synthesizeSpeechStream(a) }));
vi.mock("@/lib/llm/usageLedger", () => ({ recordSttUsage: (a: unknown) => recordSttUsage(a) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => { const b: Record<string, unknown> = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: { sales_coach_voice_id: "v1" }, error: null }) }; return b; } }),
}));
vi.mock("@/lib/coach/v5/voicePractice", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/v5/voicePractice")>()), voicePracticeAllowance: async () => st.allowance }));

import { POST as listen } from "../listen/route";
import { POST as speak } from "../speak/route";

const audioReq = (bytes = 10) => new Request("http://x/listen", { method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array(bytes) }) as never;
const speakReq = (text = "Not today, thanks.", voiceId?: string) => new Request("http://x/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(voiceId === undefined ? { text } : { text, voiceId }) }) as never;

beforeEach(() => {
  st.allowance = { state: "ok", capMinutes: 10, usedSeconds: 0, setAt: null };
  transcribeSpeech.mockReset();
  synthesizeSpeechStream.mockReset();
  recordSttUsage.mockReset();
});

describe("listen", () => {
  it.each([
    ["off", 403],
    ["used_up", 429],
    ["unknown", 503],
  ])("refuses when the allowance is %s, before any paid call", async (state, status) => {
    st.allowance = state === "unknown" ? { state } : { state, capMinutes: state === "off" ? null : 1, usedSeconds: 60, setAt: null };
    const res = await listen(audioReq());
    expect(res.status).toBe(status);
    expect(transcribeSpeech).not.toHaveBeenCalled();
  });
  it("hears the line, metered under roleplay_voice_stt for the caller's company", async () => {
    transcribeSpeech.mockResolvedValue(" Hi, I'm with Acme. ");
    const res = await listen(audioReq());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Hi, I'm with Acme." });
    expect(transcribeSpeech.mock.calls[0]![0]).toMatchObject({ mimeType: "audio/webm", meter: { engine: "roleplay_voice_stt", companyId: "c1" } });
  });
  it("an empty recording is said, not sent", async () => {
    const res = await listen(audioReq(0));
    expect(res.status).toBe(400);
    expect(transcribeSpeech).not.toHaveBeenCalled();
  });
});

describe("speak", () => {
  it("refuses when minutes are used up, before any paid call", async () => {
    st.allowance = { state: "used_up", capMinutes: 1, usedSeconds: 60, setAt: null };
    const res = await speak(speakReq());
    expect(res.status).toBe(429);
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
  });
  it("voices the reply at the fixed bitrate and meters its length from the bytes", async () => {
    const chunk = new Uint8Array(32_000); // two seconds at 128 kbps
    synthesizeSpeechStream.mockResolvedValue(new ReadableStream({ start(c) { c.enqueue(chunk); c.close(); } }));
    const res = await speak(speakReq());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect((await res.arrayBuffer()).byteLength).toBe(32_000);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "v1", outputFormat: "mp3_44100_128" });
    expect(recordSttUsage.mock.calls[0]![0]).toMatchObject({ audioSeconds: 2, attribution: { engine: "roleplay_voice_tts", companyId: "c1" } });
  });
  // C-ENAB-15/21: the rep's choice of the prospect's voice.
  it("a chosen curated voice is the one voiced, with the same one call and the same metering", async () => {
    synthesizeSpeechStream.mockResolvedValue(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(16_000)); c.close(); } }));
    const res = await speak(speakReq("Not today.", "21m00Tcm4TlvDq8ikWAM"));
    expect(res.status).toBe(200);
    expect(synthesizeSpeechStream).toHaveBeenCalledTimes(1);
    expect(synthesizeSpeechStream.mock.calls[0]![0]).toMatchObject({ voiceId: "21m00Tcm4TlvDq8ikWAM", outputFormat: "mp3_44100_128" });
    expect(recordSttUsage.mock.calls[0]![0]).toMatchObject({ audioSeconds: 1, attribution: { engine: "roleplay_voice_tts", companyId: "c1" } });
  });
  it("a voice that isn't one of the practice voices is refused in words, before any paid call", async () => {
    const res = await speak(speakReq("Not today.", "someOtherVoice"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/isn't one of the practice voices/);
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
    expect(recordSttUsage).not.toHaveBeenCalled();
  });
});
