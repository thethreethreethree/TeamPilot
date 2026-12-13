import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/care/stt — a paid transcription per call. A closed chat or a paused tenant takes no more input from the
 * widget, so it must not keep buying transcriptions either (review 2026-12-14).
 */
const st = vi.hoisted(() => ({ conv: null as null | { id: string; status: string; companyId: string | null }, active: true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/data/care", () => ({ getCareConversationByToken: vi.fn(async () => st.conv) }));
vi.mock("@/lib/care/config", () => ({ getCareTenantConfigByCompanyId: vi.fn(async () => ({ active: st.active })) }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ transcribeSpeech: vi.fn(async () => "hello") }));

import { NextRequest } from "next/server";
import { transcribeSpeech } from "@/lib/care/voice/elevenlabs";
import { POST } from "../route";

const req = () =>
  new NextRequest("http://x/api/care/stt", { method: "POST", body: new Uint8Array([1, 2, 3]), headers: { "x-care-session": "tok", "content-type": "audio/webm" } });

beforeEach(() => {
  vi.clearAllMocks();
  st.conv = { id: "c1", status: "open", companyId: "co1" };
  st.active = true;
});

describe("care speech-to-text gates", () => {
  it("a closed conversation is a 410 and nothing is transcribed", async () => {
    st.conv = { id: "c1", status: "closed", companyId: "co1" };
    expect((await POST(req())).status).toBe(410);
    expect(transcribeSpeech).not.toHaveBeenCalled();
  });
  it("a paused tenant is a 410 and nothing is transcribed", async () => {
    st.active = false;
    expect((await POST(req())).status).toBe(410);
    expect(transcribeSpeech).not.toHaveBeenCalled();
  });
  it("an open conversation of an active tenant is transcribed", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(transcribeSpeech).toHaveBeenCalledOnce();
  });
});
