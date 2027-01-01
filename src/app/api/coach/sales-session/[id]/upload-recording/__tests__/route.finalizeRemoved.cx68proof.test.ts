import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 68: the direct-to-storage Stop-save is three steps — /sign, the browser's PUT of the bytes to
 * storage, then this finalize. A manager's delete-recording (or an erasure of a call that has just ended) that marks the
 * call between the PUT and the finalize makes the finalize answer 410 at its early audioRemovedAt check — before it reads
 * storagePath — so the bytes the browser already stored are never deleted. Nothing points at them; only the nightly
 * unreferenced-upload sweep (24 h minimum age) may reach them later. The commit's claim is "each writer deletes what it
 * stored". Proof: the already-uploaded, minted, company-owned path is removed when the finalize refuses.
 */
vi.mock("@/lib/coach/remote/session/failures", () => ({ recordSessionFailure: vi.fn(async () => undefined) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => []),
  hasCanonicalTranscript: (s: Array<{ speaker: string }>) => s.some((x) => x.speaker === "agent"),
  ALREADY_HAS_TRANSCRIPT: "This session already has a transcript — start a new session to log a different call.",
}));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: vi.fn(() => false) }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({
  transcribeWithDiarization: vi.fn(async () => ({
    segments: [
      { speakerId: "speaker_0", text: "Hi there, thanks for the time.", start: 0 },
      { speakerId: "speaker_1", text: "Sure, what are you selling?", start: 3 },
    ],
    durationSeconds: 247,
  })),
}));
// Keep EXECUTABLE_EXTENSIONS real (the .exe list under test) but stub the storage side and
// shrink the size cap so an oversize case doesn't need a giant buffer.
vi.mock("@/lib/storage/assets", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/storage/assets")>();
  return {
    ...orig,
    AGENT_MAX_BYTES: 32,
    // D16: phone/video calls get a larger cap than door recordings (here 128 vs 32 bytes).
    recordingMaxBytes: (context: string | null | undefined) => (context === "phone" || context === "video" ? 128 : 32),
    ASSETS_BUCKET: "assets",
    buildStoragePath: () => "co1/abc/recording.webm",
    uploadAssetBytes: vi.fn(async () => ({ ok: true })),
    getAssetObjectInfo: vi.fn(async () => ({ sizeBytes: 10, contentType: "audio/m4a" })),
    downloadAssetBytes: vi.fn(async () => ({ ok: true, bytes: new Uint8Array([1, 2, 3]), contentType: "audio/m4a" })),
  };
});

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { getSession } from "@/lib/data/salesCoach";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { getAssetObjectInfo, downloadAssetBytes } from "@/lib/storage/assets";
import { POST } from "../route";

const setAuth = (userId: string | null) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    // The INV19 owner gate reads the caller's profile role via the server client.
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { role: "agent", sales_coach_role: null } }) }),
      }),
    }),
  });

const updateEqs: Array<{ col: string; val: unknown }> = [];
const updatePayloads: Array<Record<string, unknown>> = [];
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    storage: { from: () => ({ remove: async (paths: string[]) => (removedPaths.push(paths), { error: null }) }) },
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.update = (payload: Record<string, unknown>) => {
        updatePayloads.push(payload);
        return chain;
      };
      chain.eq = (col: string, val: unknown) => {
        updateEqs.push({ col, val });
        return chain;
      };
      chain.select = () => chain;
      chain.neq = () => chain;
      chain.like = () => chain;
      chain.limit = () => chain;
      chain.then = (r: (v: unknown) => unknown) =>
        r(pointerRefused.value && updatePayloads.length ? { data: null, error: { message: "RSS: audio removed — this call's recording was deleted" } }
          : pointerFails.value && updatePayloads.length ? { data: null, error: { message: "down" } } : { data: pathTaken.value ? [{ id: "other" }] : null, error: null });
      return chain;
    },
  });
const pathTaken = { value: false };
const pointerFails = { value: false };
const pointerRefused = { value: false };
const removedPaths: string[][] = [];

const ctx = { params: Promise.resolve({ id: "sess1" }) };
// A direct-to-storage FINALIZE request: JSON content-type + a { storagePath } body.
const jsonReq = (body: unknown) =>
  ({
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => body,
  }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => {
  vi.clearAllMocks();
  updateEqs.length = 0;
  pathTaken.value = false;
  pointerFails.value = false;
  pointerRefused.value = false;
  removedPaths.length = 0;
  updatePayloads.length = 0;
  mockAdmin();
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("co1");
  // Owner-path default: the caller (rep1) owns the session, so the INV19 gate passes.
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "in_person", agentId: "rep1" });
  (isSalesCoachManager as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);
  (getAssetObjectInfo as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ sizeBytes: 10, contentType: "audio/m4a" });
  (downloadAssetBytes as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, bytes: new Uint8Array([1, 2, 3]), contentType: "audio/m4a" });
});

describe("cross-exam round 68: finalize of an already-uploaded recording for a call marked removed", () => {
  const PATH = "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.webm";
  it("answers 410 and deletes the bytes the browser already put in storage", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(res.status).toBe(410);
    expect(removedPaths).toEqual([[PATH]]);
  });
  it("still never deletes a path that isn't a minted upload of this company (a foreign path is left alone)", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
    const res = await POST(jsonReq({ storagePath: "co2/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.webm", persistOnly: true }), ctx);
    expect([403, 410]).toContain(res.status);
    expect(removedPaths).toEqual([]);
  });
  it("a path another call already holds is never deleted", async () => {
    setAuth("rep1");
    pathTaken.value = true;
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(res.status).toBe(403);
    expect(removedPaths).toEqual([]);
  });
  it("an unminted path of this company is never deleted", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
    const res = await POST(jsonReq({ storagePath: "co1/sess9/recording.webm", persistOnly: true }), ctx);
    expect(res.status).toBe(403);
    expect(removedPaths).toEqual([]);
  });
});
