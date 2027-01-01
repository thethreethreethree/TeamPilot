import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 69 (commit 280824c65): upload-recording's finalize, for a call marked removed, now deletes the named
 * storage path once it is "a minted upload of this company that nothing else holds". "Nothing else" is checked against
 * coaching_sessions.audio_asset_url and files.storage_path only. Two other writers mint the same path shape in the same
 * bucket and keep it elsewhere: door-log's sign (pitches.audio_path) and meeting-prep documents
 * (meeting_prep_documents.storage_path). A rep (or a manager) with any audio-removed call can name such a path (a manager's
 * report card signs the pitch's audio, so its URL carries the path) and the route deletes it.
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

const removedPaths: string[][] = [];
const tablesRead: string[] = [];
// Tables that hold this minted path (as another record's audio or document), by table name.
const holders = new Set<string>();
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    storage: { from: () => ({ remove: async (paths: string[]) => (removedPaths.push(paths), { error: null }) }) },
    from: (table: string) => {
      tablesRead.push(table);
      const chain: Record<string, unknown> = {};
      for (const k of ["select", "eq", "neq", "limit", "in", "order", "update", "like"]) chain[k] = () => chain;
      chain.maybeSingle = async () => ({ data: holders.has(table) ? { id: "held" } : null, error: null });
      chain.then = (r: (v: unknown) => unknown) => r({ data: holders.has(table) ? [{ id: "held" }] : [], error: null });
      return chain;
    },
  });

const ctx = { params: Promise.resolve({ id: "sess1" }) };
// A direct-to-storage FINALIZE request: JSON content-type + a { storagePath } body.
const jsonReq = (body: unknown) =>
  ({
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => body,
  }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => {
  vi.clearAllMocks();
  removedPaths.length = 0;
  tablesRead.length = 0;
  holders.clear();
  mockAdmin();
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("co1");
  (isSalesCoachManager as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);
  (getAssetObjectInfo as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ sizeBytes: 10, contentType: "audio/m4a" });
  (downloadAssetBytes as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, bytes: new Uint8Array([1, 2, 3]), contentType: "audio/m4a" });
  setAuth("rep1");
  // A call whose recording the rep deleted (0610): any finalize on it now ends in refusedAfterRemoval.
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
});

describe("cross-exam round 69: a finalize on a removed call deletes a minted path another record holds", () => {
  // The door-log sign step and the meeting-prep document step mint the same "<co>/<yyyy>/<mm>/<uuid>.ext" shape in the
  // same bucket, and keep it in pitches.audio_path / meeting_prep_documents.storage_path, not in coaching_sessions or files.
  const PATH = "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.webm";
  it("a colleague's door pitch recording (pitches.audio_path, single-blob fallback) is never deleted", async () => {
    holders.add("pitches");
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(removedPaths).toEqual([]);
    expect(res.status).toBe(403);
  });
  it("a meeting-prep document (meeting_prep_documents.storage_path) is never deleted", async () => {
    holders.add("meeting_prep_documents");
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(removedPaths).toEqual([]);
    expect(res.status).toBe(403);
  });
});
