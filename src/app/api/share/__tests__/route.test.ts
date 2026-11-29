import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/** POST /api/share { token } (0399; token in the body since the review of 2026-11-29). Pinned: off → 410 with the reason; unknown, expired, revoked or hidden → 410; a clip has no audio; a whole untrimmed call does; each open is counted. */
const st = vi.hoisted(() => ({ link: null as Record<string, unknown> | null, hidden: new Set<string>(), trims: [] as unknown[], views: [] as unknown[], lines: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async () => ({ lines: st.lines, version: 1 })) }));
vi.mock("@/lib/storage/assets", () => ({ assetUrlToStoragePath: () => "rec/s1.webm", signAssetUrl: vi.fn(async () => "https://signed.example/s1") }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: table === "call_share_links" ? st.link : table === "coaching_sessions" ? { id: "s1", client_label: "Acme", started_at: "2026-11-20T10:00:00Z", audio_started_at: null, audio_asset_url: "assets/rec/s1.webm" } : null, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: table === "recording_trims" ? st.trims : [], error: null });
      q.insert = async (row: unknown) => (st.views.push(row), { error: null });
      return q;
    },
  }),
}));
import { POST } from "../route";

const TOKEN = "A".repeat(32);
const get = () => POST(new NextRequest("http://x/api/share", { method: "POST", body: JSON.stringify({ token: TOKEN }), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  process.env.EXTERNAL_SHARING_ENABLED = "true";
  st.link = { id: "l1", company_id: "co1", session_id: "s1", start_ms: null, end_ms: null, expires_at: new Date(Date.now() + 86_400_000).toISOString(), revoked_at: null };
  st.hidden = new Set();
  st.trims = [];
  st.views = [];
  st.lines = [{ seq: 1, speaker: "agent", text: "Hi", atMs: 0 }, { seq: 2, speaker: "customer", text: "Hello", atMs: 70_000 }];
});
afterEach(() => {
  delete process.env.EXTERNAL_SHARING_ENABLED;
});

describe("a shared call", () => {
  it("switched off → 410 with the reason, nothing read", async () => {
    delete process.env.EXTERNAL_SHARING_ENABLED;
    const r = await get();
    expect(r.status).toBe(410);
    expect((await r.json()).error).toMatch(/switched off/);
    expect(st.views).toEqual([]);
  });
  it("a whole untrimmed call: its lines and recording; the open is counted", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.audioUrl).toBe("https://signed.example/s1");
    expect(j.lines.map((l: { speaker: string }) => l.speaker)).toEqual(["rep", "customer"]);
    expect(st.views).toEqual([{ link_id: "l1", company_id: "co1" }]);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-robots-tag")).toMatch(/noindex/);
  });
  it("a clip: its lines only, no recording", async () => {
    st.link = { ...st.link!, start_ms: 60_000, end_ms: 90_000 };
    const j = await (await get()).json();
    expect(j.audioUrl).toBeNull();
    expect(j.lines.map((l: { text: string }) => l.text)).toEqual(["Hello"]);
  });
  it("revoked, expired, hidden or unknown → 410 and nothing counted", async () => {
    st.link = { ...st.link!, revoked_at: "2026-11-27T00:00:00Z" };
    expect((await get()).status).toBe(410);
    st.link = { ...st.link!, revoked_at: null, expires_at: "2020-01-01T00:00:00Z" };
    expect((await get()).status).toBe(410);
    st.link = { ...st.link!, expires_at: new Date(Date.now() + 86_400_000).toISOString() };
    st.hidden = new Set(["s1"]);
    expect((await get()).status).toBe(410);
    st.hidden = new Set();
    st.link = null;
    expect((await get()).status).toBe(410);
    expect(st.views).toEqual([]);
  });
  it("a malformed token → 410 without a lookup", async () => {
    const r = await POST(new NextRequest("http://x/api/share", { method: "POST", body: JSON.stringify({ token: "short" }) }));
    expect(r.status).toBe(410);
  });
  // 0405 (F9.14): a player link is the recording only.
  it("a player link: the recording and no lines; without a playable recording, 410", async () => {
    st.link = { ...st.link!, kind: "player" };
    const j = await (await get()).json();
    // The recording and nothing else: no name, no date, no lines (review 2026-11-30).
    expect(j).toEqual({ audioUrl: "https://signed.example/s1", player: true });
    st.trims = [{ id: "t1", start_ms: 0, end_ms: 1000 }];
    expect((await get()).status).toBe(410);
  });
  it("a page expecting the other kind: refused, nothing read or counted; a refresh isn't an open", async () => {
    const post = (b: unknown) => POST(new NextRequest("http://x/api/share", { method: "POST", body: JSON.stringify(b) }));
    expect((await post({ token: TOKEN, expect: "player" })).status).toBe(410);
    expect(st.views).toEqual([]);
    expect((await post({ token: TOKEN, expect: "link", refresh: true })).status).toBe(200);
    expect(st.views).toEqual([]);
  });
});

describe("a recording that should play but can't be signed", () => {
  it("is a retry (503), never 'nothing to play'", async () => {
    const assets = await import("@/lib/storage/assets");
    (assets.signAssetUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(503);
  });
});
