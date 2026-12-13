import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * POST /api/coach/remote/:id/trimmed-audio (review 2026-12-13). Pinned: the call is opened as the caller (404 when
 * they can't), pinned to their company; no stored recording is a 409; a failed trims read is a 500, never "no trims";
 * no trims or a copy already made makes nothing; otherwise the copy is made for exactly the active trims, and a failed
 * copy is a 500.
 */
const st = vi.hoisted(() => ({ session: null as Record<string, unknown> | null, trims: [] as unknown[], trimsFail: false, exists: false, renderFail: false, rendered: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/storage/assets", () => ({ assetUrlToStoragePath: (u: string | null) => (u?.startsWith("assets-v1/") ? u.slice(10) : null) }));
vi.mock("@/lib/coach/remote/trimRead", () => ({
  activeTrimsBySession: vi.fn(async (_a: unknown, _c: string, ids: string[]) => {
    if (st.trimsFail) throw new Error("boom");
    return new Map(ids.map((i) => [i, st.trims]));
  }),
}));
vi.mock("@/lib/coach/remote/trimmedAudio", () => ({
  playablePath: vi.fn(async (a: { sourcePath: string; active: unknown[] }) => (!a.active.length || st.exists ? { path: a.sourcePath } : { preparing: true })),
}));
vi.mock("@/lib/coach/remote/trimmedAudioRender", () => ({
  renderTrimmedAudio: vi.fn(async (a: unknown) => {
    if (st.renderFail) throw new Error("ffmpeg");
    st.rendered.push(a);
    return "path";
  }),
}));
import { POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const post = () => POST(new NextRequest(`http://x/api/coach/remote/${ID}/trimmed-audio`, { method: "POST" }), { params: Promise.resolve({ id: ID }) });
const TRIM = { id: "t1", start_ms: 1000, end_ms: 2000 };
beforeEach(() => {
  st.session = { id: ID, companyId: "co1", audioAssetUrl: "assets-v1/co1/2026/12/a.webm" };
  st.trims = [TRIM];
  st.trimsFail = false;
  st.exists = false;
  st.renderFail = false;
  st.rendered = [];
});

describe("POST trimmed-audio", () => {
  it("makes the copy for exactly the active trims, pinned to the caller's company", async () => {
    const r = await post();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ready: true });
    expect(st.rendered).toEqual([{ companyId: "co1", sessionId: ID, sourcePath: "co1/2026/12/a.webm", active: [TRIM] }]);
  });
  it("no trims, or the copy already made: ready, nothing made", async () => {
    st.trims = [];
    expect((await post()).status).toBe(200);
    st.trims = [TRIM];
    st.exists = true;
    expect((await post()).status).toBe(200);
    expect(st.rendered).toEqual([]);
  });
  it("a call the caller can't open, or another company's, is a 404", async () => {
    st.session = null;
    expect((await post()).status).toBe(404);
    st.session = { id: ID, companyId: "co2", audioAssetUrl: "assets-v1/co2/a.webm" };
    expect((await post()).status).toBe(404);
    expect(st.rendered).toEqual([]);
  });
  it("no stored recording is a 409; a failed trims read or copy is a 500", async () => {
    st.session = { id: ID, companyId: "co1", audioAssetUrl: "https://elsewhere/a.mp3" };
    expect((await post()).status).toBe(409);
    st.session = { id: ID, companyId: "co1", audioAssetUrl: "assets-v1/co1/a.webm" };
    st.trimsFail = true;
    expect((await post()).status).toBe(500);
    st.trimsFail = false;
    st.renderFail = true;
    expect((await post()).status).toBe(500);
  });
});
