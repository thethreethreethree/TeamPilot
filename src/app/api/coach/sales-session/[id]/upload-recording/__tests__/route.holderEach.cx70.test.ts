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
type Q = { table: string; calls: Array<[string, unknown[]]> };
const queries: Q[] = [];
const holders = new Set<string>();
const broken = new Set<string>();
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    storage: { from: () => ({ remove: async (paths: string[]) => (removedPaths.push(paths), { error: null }) }) },
    from: (table: string) => {
      const q: Q = { table, calls: [] };
      queries.push(q);
      const chain: Record<string, unknown> = {};
      for (const k of ["select", "eq", "neq", "limit", "in", "order", "update", "like"]) chain[k] = (...a: unknown[]) => (q.calls.push([k, a]), chain);
      const answer = () => (broken.has(table) ? { data: null, error: { message: "down" } } : { data: holders.has(table) ? [{ id: "held" }] : [], error: null });
      chain.maybeSingle = async () => answer();
      chain.then = (r: (v: unknown) => unknown) => r(answer());
      return chain;
    },
  });

const ctx = { params: Promise.resolve({ id: "sess1" }) };
const jsonReq = (body: unknown) =>
  ({
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => body,
  }) as unknown as Parameters<typeof POST>[0];

const PATH = "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.webm";
// [table, column] for the five holders beyond other calls and files (0299's list), each matched anywhere in the column.
const LIKE_HOLDERS: Array<[string, string]> = [
  ["coaching_retranscribe_cache", "audio_asset_url"],
  ["care_rcd_media", "storage_path"],
  ["meeting_prep_documents", "storage_path"],
  ["pitch_scores", "audio_url"],
  ["pitches", "audio_path"],
];

beforeEach(() => {
  vi.clearAllMocks();
  removedPaths.length = 0;
  queries.length = 0;
  holders.clear();
  broken.clear();
  mockAdmin();
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("co1");
  (isSalesCoachManager as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);
  (getAssetObjectInfo as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ sizeBytes: 10, contentType: "audio/m4a" });
  (downloadAssetBytes as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, bytes: new Uint8Array([1, 2, 3]), contentType: "audio/m4a" });
  setAuth("rep1");
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "sess1", context: "phone", agentId: "rep1", audioRemovedAt: "2027-01-01T21:00:00Z" });
});

describe("review round 70: every holder of a minted path is checked, in the caller's company", () => {
  it.each(LIKE_HOLDERS)("%s.%s is read pinned to the company, matching the path anywhere in the column", async (table, col) => {
    await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    const q = queries.find((x) => x.table === table);
    expect(q).toBeTruthy();
    expect(q!.calls).toContainEqual(["eq", ["company_id", "co1"]]);
    // A pointer such as pitch_scores' "assets-v1/<path>" holds the path inside a longer value, so an exact match misses it.
    expect(q!.calls).toContainEqual(["like", [col, `%${PATH}%`]]);
  });
  it("the re-transcribe cache of this same call does not count as another holder", async () => {
    await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(queries.find((x) => x.table === "coaching_retranscribe_cache")!.calls).toContainEqual(["neq", ["session_id", "sess1"]]);
  });
  it.each(LIKE_HOLDERS)("a path %s holds is refused and never deleted", async (table) => {
    holders.add(table);
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(res.status).toBe(403);
    expect(removedPaths).toEqual([]);
  });
  it.each(LIKE_HOLDERS)("a failed read of %s is a 503 and deletes nothing", async (table) => {
    broken.add(table);
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(res.status).toBe(503);
    expect(removedPaths).toEqual([]);
  });
  it("nothing holds it: the upload for the removed call is deleted (410)", async () => {
    const res = await POST(jsonReq({ storagePath: PATH, persistOnly: true }), ctx);
    expect(res.status).toBe(410);
    expect(removedPaths).toEqual([[PATH]]);
  });
});
