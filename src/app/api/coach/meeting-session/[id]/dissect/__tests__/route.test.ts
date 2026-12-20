import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

/**
 * POST /api/coach/meeting-session/[id]/dissect — the post-meeting review. Boundaries: 401/404/403(non-owner)/
 * 400(sales session); the stored dissect event is the CACHE (returns it without re-transcribing); 409 when
 * there's no audio; happy path transcribes → generate-and-store → returns.
 */
const state = vi.hoisted(() => ({
  cachedPayload: null as unknown,
  cachedKind: "meeting.dissect_generated" as string,
  storagePath: "co/s1/recording.webm" as string | null,
  cacheErr: null as { message: string } | null,
  prepThrows: false,
  prep: null as null | { id: string; goal: string; topics: unknown[] },
  docThrows: false,
  cachedAt: new Date().toISOString() as string,
  inserts: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/lib/data/meetingPrep", () => ({
  getMeetingPrepBySession: vi.fn(async () => {
    if (state.prepThrows) throw new Error("meeting prep read failed: timeout");
    return state.prep;
  }),
  getPrepDocContext: vi.fn(async (_id: string, _max?: number, opts?: { strict?: boolean }) => {
    if (state.docThrows && opts?.strict) throw new Error("getPrepDocContext failed: timeout");
    return "";
  }),
}));

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => {
  // Chainable builder (select/eq/in/order/limit all return the builder); maybeSingle resolves the cached event.
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) builder[m] = () => builder;
  builder.maybeSingle = async () => ({
    data: state.cachedPayload ? { payload: state.cachedPayload, kind: state.cachedKind, created_at: state.cachedAt } : null,
    error: state.cacheErr,
  });
  builder.insert = async (row: Record<string, unknown>) => (state.inserts.push(row), { error: null });
  return { createAdminClient: () => ({ from: () => builder }) };
});
vi.mock("@/lib/storage/assets", () => ({
  assetUrlToStoragePath: () => state.storagePath,
  downloadAssetBytes: vi.fn(async () => ({ ok: true, bytes: new Uint8Array([1, 2, 3]), contentType: "audio/webm" })),
}));
vi.mock("@/lib/care/voice/elevenlabs", () => ({
  transcribeWithDiarization: vi.fn(async () => ({ segments: [{ speakerId: "speaker_0", text: "hi", start: 0 }], durationSeconds: 60 })),
}));
vi.mock("@/lib/coach/strategy/meeting/generateMeetingDissect", () => ({
  generateAndStoreMeetingDissect: vi.fn(async () => ({ hasSignal: true, decisions: [{ decision: "Ship", context: "" }], actions: [], openItems: [], effectiveness: null })),
}));

import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/data/salesCoach";
import { transcribeWithDiarization } from "@/lib/care/voice/elevenlabs";
import { generateAndStoreMeetingDissect } from "@/lib/coach/strategy/meeting/generateMeetingDissect";
import { POST } from "../route";

const OWNER = "facil-1";
const asMock = (fn: unknown) => fn as unknown as ReturnType<typeof vi.fn>;
function setAuth(userId: string | null) {
  asMock(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) } });
}
const req = () => ({ url: "https://x/api/coach/meeting-session/s1/dissect" }) as unknown as NextRequest;
const ctx = { params: Promise.resolve({ id: "s1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  state.cachedPayload = null;
  state.cachedKind = "meeting.dissect_generated";
  state.storagePath = "co/s1/recording.webm";
  state.cacheErr = null;
  state.prepThrows = false;
  state.prep = null;
  state.docThrows = false;
  state.cachedAt = new Date().toISOString();
  state.inserts = [];
  setAuth(OWNER);
  asMock(getSession).mockResolvedValue({ id: "s1", agentId: OWNER, companyId: "co1", sessionKind: "meeting", audioAssetUrl: "assets-v1/co/s1/recording.webm", clientLabel: "Sync" });
});

describe("POST meeting-session dissect", () => {
  it("401 unauthenticated", async () => { setAuth(null); expect((await POST(req(), ctx)).status).toBe(401); });

  it("404 when the session isn't found", async () => {
    asMock(getSession).mockResolvedValue(null);
    expect((await POST(req(), ctx)).status).toBe(404);
  });

  it("403 for a non-owner", async () => {
    asMock(getSession).mockResolvedValue({ id: "s1", agentId: "someone", companyId: "co1", sessionKind: "meeting" });
    expect((await POST(req(), ctx)).status).toBe(403);
  });

  it("400 for a sales session", async () => {
    asMock(getSession).mockResolvedValue({ id: "s1", agentId: OWNER, companyId: "co1", sessionKind: "sales" });
    expect((await POST(req(), ctx)).status).toBe(400);
  });

  it("returns the cached dissect event WITHOUT re-transcribing", async () => {
    state.cachedPayload = { decisions: [{ decision: "cached" }], coach_version: "meeting-dissect-v1" };
    const res = await POST(req(), ctx);
    const json = await res.json();
    expect(json.cached).toBe(true);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
    expect(generateAndStoreMeetingDissect).not.toHaveBeenCalled();
  });

  it("honors a dissect_attempted marker — returns empty WITHOUT re-transcribing (finding #1 cost loop)", async () => {
    state.cachedPayload = { reason: "no_signal" };
    state.cachedKind = "meeting.dissect_attempted";
    const res = await POST(req(), ctx);
    const json = await res.json();
    expect(json).toMatchObject({ dissect: null, cached: true, empty: true });
    expect(transcribeWithDiarization).not.toHaveBeenCalled(); // the whole point: no re-charge
  });

  it("a failed paid attempt a minute ago: 503 retryable WITHOUT re-transcribing (review 2026-12-14)", async () => {
    state.cachedPayload = { reason: "transient" };
    state.cachedKind = "meeting.dissect_transient";
    state.cachedAt = new Date(Date.now() - 60_000).toISOString();
    const res = await POST(req(), ctx);
    expect(res.status).toBe(503);
    expect((await res.json()).retryable).toBe(true);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
  });

  it("a failed attempt past the cooldown: tries again", async () => {
    state.cachedPayload = { reason: "transient" };
    state.cachedKind = "meeting.dissect_transient";
    state.cachedAt = new Date(Date.now() - 6 * 60_000).toISOString();
    await POST(req(), ctx);
    expect(transcribeWithDiarization).toHaveBeenCalled();
  });

  it("a transient outcome writes the cooldown marker, with no transcript text", async () => {
    asMock(generateAndStoreMeetingDissect).mockResolvedValueOnce({ outcome: "transient" });
    const res = await POST(req(), ctx);
    expect(res.status).toBe(503);
    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]).toMatchObject({ kind: "meeting.dissect_transient", subject: "meeting_session:s1" });
    expect(JSON.stringify(state.inserts[0])).not.toContain("hi");
  });

  it("409 when there's no saved audio", async () => {
    asMock(getSession).mockResolvedValue({ id: "s1", agentId: OWNER, companyId: "co1", sessionKind: "huddle", audioAssetUrl: null });
    state.storagePath = null;
    expect((await POST(req(), ctx)).status).toBe(409);
  });

  it("409 while the meeting is live or its recording is still saving: nothing transcribed or stored (review 2026-12-21)", async () => {
    asMock(getSession).mockResolvedValue({ id: "s1", agentId: OWNER, companyId: "co1", sessionKind: "meeting", audioAssetUrl: null, status: "active", endedAt: null });
    let res = await POST(req(), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/still going/);
    asMock(getSession).mockResolvedValue({ id: "s1", agentId: OWNER, companyId: "co1", sessionKind: "meeting", audioAssetUrl: null, status: "ended", endedAt: new Date(Date.now() - 10_000).toISOString() });
    res = await POST(req(), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/still saving/);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
    expect(generateAndStoreMeetingDissect).not.toHaveBeenCalled();
  });

  it("happy path: transcribes (N-party auto), generate-and-stores, returns", async () => {
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.cached).toBe(false);
    expect(json.dissect.hasSignal).toBe(true);
    expect(transcribeWithDiarization).toHaveBeenCalledTimes(1);
    // N-party: numSpeakers NOT pinned to 2 (auto-detect)
    expect(asMock(transcribeWithDiarization).mock.calls[0]?.[0].numSpeakers).toBeUndefined();
    expect(asMock(generateAndStoreMeetingDissect).mock.calls[0]?.[0].segments[0].speaker).toBe("speaker_0");
  });

  it("503 when the cache read FAILS — no transcription, no AI, nothing charged (review 2026-12-14)", async () => {
    state.cacheErr = { message: "connection reset" };
    expect((await POST(req(), ctx)).status).toBe(503);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
    expect(generateAndStoreMeetingDissect).not.toHaveBeenCalled();
  });

  it("503 when the prep read FAILS — before any paid work, so no agenda-less review is cached", async () => {
    state.prepThrows = true;
    expect((await POST(req(), ctx)).status).toBe(503);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
    expect(generateAndStoreMeetingDissect).not.toHaveBeenCalled();
  });
  it("503 when the prep DOCUMENTS read fails, before any paid work (review 2026-12-21)", async () => {
    state.prep = { id: "p1", goal: "Decide the launch date", topics: [] };
    state.docThrows = true;
    expect((await POST(req(), ctx)).status).toBe(503);
    expect(transcribeWithDiarization).not.toHaveBeenCalled();
    expect(generateAndStoreMeetingDissect).not.toHaveBeenCalled();
  });
});
