import { describe, it, expect, vi, beforeEach } from "vitest";

/** Review 2026-12-13: a silenced copy is never left behind for a recording that was deleted or erased during the copy. */
vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({ exists: [] as boolean[], uploads: [] as string[], removed: [] as string[][] }));
vi.mock("@/lib/storage/assets", () => ({
  ASSETS_BUCKET: "assets-v1",
  signAssetUrl: vi.fn(async () => "https://signed.example/src"),
  getAssetObjectInfo: vi.fn(async () => (st.exists.shift() ?? true ? { sizeBytes: 1, contentType: "audio/webm" } : null)),
}));
vi.mock("@/lib/audio/cutClip", () => ({ cutClip: vi.fn(async () => Buffer.from("mp3")) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: async (path: string) => (st.uploads.push(path), { error: null }),
        remove: async (paths: string[]) => (st.removed.push(paths), { error: null }),
      }),
    },
  }),
}));
import { renderTrimmedAudio } from "../trimmedAudioRender";

const args = { companyId: "co", sessionId: "s1", sourcePath: "co/s1/recording.webm", active: [{ start_ms: 1000, end_ms: 2000 }] };
beforeEach(() => {
  st.exists = [];
  st.uploads = [];
  st.removed = [];
});

describe("renderTrimmedAudio", () => {
  it("stores the copy under the call's trimmed folder while the recording exists", async () => {
    const path = await renderTrimmedAudio(args);
    expect(path).toMatch(/^co\/s1\/trimmed\/[0-9a-f]{24}\.mp3$/);
    expect(st.uploads).toEqual([path]);
    expect(st.removed).toEqual([]);
  });
  it("a recording gone before the upload: nothing is stored", async () => {
    st.exists = [false];
    await expect(renderTrimmedAudio(args)).rejects.toThrow(/gone; no copy stored/);
    expect(st.uploads).toEqual([]);
  });
  it("a recording removed during the upload: the copy just written is removed again", async () => {
    st.exists = [true, false];
    await expect(renderTrimmedAudio(args)).rejects.toThrow(/removed during the copy; copy removed/);
    expect(st.removed).toEqual([st.uploads]);
  });
});

describe("makeMissingCopies", () => {
  it("one copy per run (a second would outrun the route), and the same copy is never made twice at once", async () => {
    const { makeMissingCopies } = await import("../trimmedAudioRender");
    const other = { ...args, sessionId: "s2" };
    await makeMissingCopies([args, other]);
    expect(st.uploads).toHaveLength(1);
    st.uploads = [];
    await Promise.all([makeMissingCopies([args]), makeMissingCopies([args])]);
    expect(st.uploads).toHaveLength(1);
  });
});
