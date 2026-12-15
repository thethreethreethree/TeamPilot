import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/report-card/[pitchId] — the door player (2026-12-06).
 *
 * The recording is signed ONLY after the caller's own access rules returned the pitch row (rep or their managers).
 * Allowed: the row comes back → a short-lived link, and the storage path itself is never sent. Refused: no row
 * (not theirs, or no such pitch) → 404 and nothing is signed. No recording → no link, never a dead player.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/storage/assets", () => ({ signAssetUrl: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { signAssetUrl } from "@/lib/storage/assets";
import { GET } from "../route";

const PATH = "co1/doorlog/rec-12345678/recording.webm";

function fakeSb(pitch: Record<string, unknown> | null, failTable?: string) {
  const one = (data: unknown, table?: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (table && table === failTable ? { data: null, error: { message: "down" } } : { data, error: null }) }) }) });
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => {
      if (table === "pitches") return one(pitch);
      if (table === "pitch_transcripts") return one({ text: "Hi.", word_count: 1, lines: [{ startMs: 0, endMs: 500, text: "Hi." }] }, table);
      if (table === "pitch_analyses") return one(null, table);
      throw new Error(`unexpected table ${table}`);
    },
  };
}
const row = (audio_path: string | null) => ({
  id: "ec6ef230-f182-4039-8e79-4566b9c58adc", name: "Blue door", status: "complete", error: null, recorded_at: "2026-12-06T10:00:00Z",
  duration_ms: 30_000, audio_path, door_knocks: { outcome: "sold" },
});
const call = () => GET({} as never, { params: Promise.resolve({ pitchId: "ec6ef230-f182-4039-8e79-4566b9c58adc" }) });

beforeEach(() => vi.clearAllMocks());

describe("door player link", () => {
  it("allowed: the caller can see the pitch → a 15-minute link, and the storage path is never returned", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(row(PATH)) as never);
    vi.mocked(signAssetUrl).mockResolvedValue("https://signed.example/rec?token=t");
    const res = await call();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.audioUrl).toBe("https://signed.example/rec?token=t");
    expect(signAssetUrl).toHaveBeenCalledWith({ storagePath: PATH, expiresInSeconds: 900 });
    expect(JSON.stringify(json)).not.toContain(PATH);
  });

  it("refused: the access rules return no row → 404 and nothing is signed", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(null) as never);
    const res = await call();
    expect(res.status).toBe(404);
    expect(signAssetUrl).not.toHaveBeenCalled();
  });

  it("no recording, or one that can't be signed (erased / trimmed) → no link", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(row(null)) as never);
    expect((await (await call()).json()).audioUrl).toBeNull();
    expect(signAssetUrl).not.toHaveBeenCalled();

    vi.mocked(createClient).mockResolvedValue(fakeSb(row(PATH)) as never);
    vi.mocked(signAssetUrl).mockRejectedValue(new Error("Object not found"));
    expect((await (await call()).json()).audioUrl).toBeNull();
  });
});

describe("door conversation on the detail", () => {
  it("no rep named by the read → no conversation numbers", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(row(null)) as never);
    expect((await (await call()).json()).conversation).toBeNull();
  });
});

describe("a failed transcript or analysis read (review 2026-12-14)", () => {
  it.each(["pitch_transcripts", "pitch_analyses"])("a failed %s read throws (a 500), never a bare scored pitch", async (table) => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(row(null), table) as never);
    await expect(call()).rejects.toThrow(/read failed/);
  });
});
