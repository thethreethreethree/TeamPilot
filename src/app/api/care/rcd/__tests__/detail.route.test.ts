import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * RCD detail route (/api/care/rcd/[id]) — the read the RCD panel/sheet hits when an agent opens a
 * capture. Verifies: 404 when the conversation isn't visible to the tenant (RLS yields nothing);
 * happy path groups each message's media under it and attaches a signed URL from the batch sign;
 * a media object with no bytes (the common pre-Phase-2c case) degrades to url:null (placeholder).
 */

vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));

import { GET } from "@/app/api/care/rcd/[id]/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";

// Minimal RLS-client mock: .from(table).select().eq()[.order()|.maybeSingle()|await]; storage.createSignedUrls.
function makeSb(store: {
  conv: unknown;
  messages: unknown[];
  media: unknown[];
  signErrorPaths?: string[];
  convError?: unknown;
  messagesError?: unknown;
}) {
  return {
    from(table: string) {
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        maybeSingle: () => Promise.resolve({ data: store.conv, error: store.convError ?? null }),
        // messages and media are paged: .range(from, to); the first page holds every row, later pages are empty.
        range: (from: number) => {
          if (table === "care_rcd_messages" && store.messagesError) return Promise.resolve({ data: null, error: store.messagesError });
          const rows = table === "care_rcd_messages" ? store.messages : table === "care_rcd_media" ? store.media : [];
          return Promise.resolve({ data: from === 0 ? rows : [], error: null });
        },
      };
      return builder;
    },
    storage: {
      from: () => ({
        createSignedUrls: (paths: string[]) =>
          Promise.resolve({
            data: paths.map((p) => ({
              path: p,
              signedUrl: store.signErrorPaths?.includes(p) ? "" : `https://storage/signed/${p}`,
              error: store.signErrorPaths?.includes(p) ? "not found" : null,
            })),
            error: null,
          }),
      }),
    },
  };
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => vi.clearAllMocks());

describe("GET /api/care/rcd/[id]", () => {
  it("401s when unauthenticated", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({ ok: false, error: "no", status: 401 } as never);
    const res = await GET(new Request("http://x"), ctx("a9f7e979-65d6-4f79-8a52-9102a973b8b9"));
    expect(res.status).toBe(401);
  });

  it("404s when the conversation isn't visible to the tenant (RLS yields nothing)", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({
      ok: true,
      sb: makeSb({ conv: null, messages: [], media: [] }),
    } as never);
    const res = await GET(new Request("http://x"), ctx("30b57788-63d2-4537-89f5-e074ec46a1ca"));
    expect(res.status).toBe(404);
  });

  it("groups media under its message and attaches a signed URL", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({
      ok: true,
      sb: makeSb({
        conv: { id: "a9f7e979-65d6-4f79-8a52-9102a973b8b9", channel: "whatsapp", message_count: 2, captured_at: "2026-07-26T00:00:00Z" },
        messages: [
          { id: "m0", seq: 0, role: "customer", sender: "Alice", body: "see attached" },
          { id: "m1", seq: 1, role: "agent", sender: null, body: "got it" },
        ],
        media: [
          { id: "med0", message_id: "m0", media_type: "image", storage_path: "co/a9f7e979-65d6-4f79-8a52-9102a973b8b9/med0", filename: "a.jpg", alt: null, content_type: null, byte_size: null },
        ],
      }),
    } as never);
    const res = await GET(new Request("http://x"), ctx("a9f7e979-65d6-4f79-8a52-9102a973b8b9"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.messages).toHaveLength(2);
    expect(json.messages[0].media).toHaveLength(1);
    expect(json.messages[0].media[0].url).toBe("https://storage/signed/co/a9f7e979-65d6-4f79-8a52-9102a973b8b9/med0");
    expect(json.messages[1].media).toHaveLength(0);
  });

  it("degrades a byte-less media object to url:null (placeholder), not a broken image", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({
      ok: true,
      sb: makeSb({
        conv: { id: "a9f7e979-65d6-4f79-8a52-9102a973b8b9", channel: "gmail", message_count: 1, captured_at: "2026-07-26T00:00:00Z" },
        messages: [{ id: "m0", seq: 0, role: "customer", sender: null, body: "" }],
        media: [{ id: "med0", message_id: "m0", media_type: "image", storage_path: "co/a9f7e979-65d6-4f79-8a52-9102a973b8b9/med0", filename: "x.png", alt: null, content_type: null, byte_size: null }],
        signErrorPaths: ["co/a9f7e979-65d6-4f79-8a52-9102a973b8b9/med0"], // no bytes uploaded yet → sign fails
      }),
    } as never);
    const res = await GET(new Request("http://x"), ctx("a9f7e979-65d6-4f79-8a52-9102a973b8b9"));
    const json = await res.json();
    expect(json.messages[0].media[0].url).toBeNull();
  });
  it("a real conversation read failure is a 500, not a 404 (review 2026-12-14)", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({
      ok: true,
      sb: makeSb({ conv: null, messages: [], media: [], convError: { code: "08006", message: "connection reset" } }),
    } as never);
    expect((await GET(new Request("http://x"), ctx("a9f7e979-65d6-4f79-8a52-9102a973b8b9"))).status).toBe(500);
  });

  it("a failed messages read is a 500, not a conversation shown with no messages (review 2026-12-14)", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({
      ok: true,
      sb: makeSb({ conv: { id: "a9f7e979-65d6-4f79-8a52-9102a973b8b9" }, messages: [], media: [], messagesError: { message: "connection reset" } }),
    } as never);
    expect((await GET(new Request("http://x"), ctx("a9f7e979-65d6-4f79-8a52-9102a973b8b9"))).status).toBe(500);
  });
});
