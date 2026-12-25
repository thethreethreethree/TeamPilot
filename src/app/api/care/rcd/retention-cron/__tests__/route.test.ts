import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * GET /api/care/rcd/retention-cron — the ONLY delete path for RCD (customer PII scraped from third-party
 * channels). Previously untested. Pins the CRON_SECRET auth gate (503 when unset = purge disabled; 401 on
 * a wrong/absent Bearer — a public cron endpoint that must not be triggerable by anyone) and the honest
 * degrade when the RCD table read fails (0194 unapplied / read error → purged:0, no crash). constantTimeEqual
 * is the real primitive (tested separately); createAdminClient is mocked.
 */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const req = (authHeader?: string) =>
  ({
    headers: {
      get: (k: string) => (k.toLowerCase() === "authorization" ? (authHeader ?? null) : null),
    },
  }) as unknown as Parameters<typeof GET>[0];

// admin.from("care_rcd_conversations").select().lt().order().limit() -> { data, error }
const adminRead = (o: { data?: unknown; error?: unknown }) => ({
  from: () => ({
    select: () => ({
      lt: () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: o.data ?? null, error: o.error ?? null }) }) }) }),
    }),
  }),
});
// A keyset read: lt() then, from the second batch on, or() with the cursor; each read hands out the next page.
const pagedRead = (pages: Array<Array<{ id: string; captured_at?: string }>>, cursors: string[]) => {
  let n = 0;
  const tail = () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: pages[n++] ?? [], error: null }) }) }) });
  return () => ({ lt: () => ({ ...tail(), or: (c: string) => (cursors.push(c), tail()) }) });
};
const setAdmin = (v: unknown) =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(v);

const OLD = process.env.CRON_SECRET;
afterEach(() => {
  if (OLD === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = OLD;
  vi.clearAllMocks();
});

describe("GET /api/care/rcd/retention-cron", () => {
  it("503 when CRON_SECRET is unset — purge stays disabled until configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer anything"))).status).toBe(503);
  });

  it("401 on a wrong or absent Bearer token (public endpoint, not anyone-triggerable)", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect((await GET(req(undefined))).status).toBe(401);
  });

  it("degrades honestly to purged:0 (no crash) when the RCD table doesn't exist yet", async () => {
    process.env.CRON_SECRET = "s3cret";
    setAdmin(adminRead({ error: { code: "42P01", message: "relation care_rcd_conversations does not exist" } }));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect((await res.json()).purged).toBe(0);
  });

  it("any other read error is a 500 the scheduler sees, not 'nothing expired' (review 2026-12-14)", async () => {
    process.env.CRON_SECRET = "s3cret";
    vi.spyOn(console, "error").mockImplementation(() => {});
    setAdmin(adminRead({ error: { code: "57014", message: "statement timeout" } }));
    expect((await GET(req("Bearer s3cret"))).status).toBe(500);
  });

  // Fuller mock for the purge loop: routes conversations (read + delete), media (read), and storage.remove.
  const fullAdmin = (o: {
    conversations: Array<{ id: string }>;
    media: Array<{ conversation_id: string; storage_path: string }>;
    removeError?: unknown;
    deleteError?: unknown;
    mediaError?: unknown;
    deleted?: string[];
    pages?: Array<Array<{ id: string; captured_at?: string }>>;
    cursors?: string[];
  }) => {
    // One pager for the whole run: each read of the conversations hands out the next page.
    const paged = o.pages ? pagedRead(o.pages, o.cursors ?? []) : null;
    return {
    from: (t: string) => {
      if (t === "care_rcd_conversations") {
        return {
          select: paged ?? (() => ({
            lt: () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: o.conversations, error: null }) }) }) }),
          })),
          delete: () => ({ eq: async (_c: string, id: string) => (o.deleted?.push(id), { error: o.deleteError ?? null }) }),
        };
      }
      if (t === "care_rcd_media") {
        // Paged like PostgREST: at most 1000 rows a reply.
        return {
          select: () => ({
            in: (_c: string, ids: string[]) => ({
              order: () => ({
                range: async (from: number, to: number) =>
                  o.mediaError
                    ? { data: null, error: o.mediaError }
                    : { data: o.media.filter((m) => ids.includes(m.conversation_id)).slice(from, Math.min(to + 1, from + 1000)), error: null },
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${t}`);
    },
    storage: { from: () => ({ remove: async () => ({ error: o.removeError ?? null }) }) },
    };
  };

  it("leaves the row (does NOT delete) when the byte-removal fails — bytes are never orphaned", async () => {
    process.env.CRON_SECRET = "s3cret";
    setAdmin(
      fullAdmin({
        conversations: [{ id: "c1" }],
        media: [{ conversation_id: "c1", storage_path: "p1" }],
        removeError: { message: "network error" }, // a REAL storage failure (not 'not found')
      })
    );
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(body.purged).toBe(0); // row NOT deleted while its bytes may still exist
    expect(body.storageErrors).toBe(1);
    expect(res.status).toBe(500); // a failed removal fails the run (review 2026-12-14)
  });

  it("purges (removes bytes THEN deletes the row) on the happy path", async () => {
    process.env.CRON_SECRET = "s3cret";
    setAdmin(
      fullAdmin({
        conversations: [{ id: "c1" }],
        media: [{ conversation_id: "c1", storage_path: "p1" }],
        removeError: null,
        deleteError: null,
      })
    );
    const res = await GET(req("Bearer s3cret"));
    expect((await res.json()).purged).toBe(1);
  });

  it("removes every file of a conversation with more than 1000, in slices (review 2026-12-14)", async () => {
    process.env.CRON_SECRET = "s3cret";
    const removed: string[] = [];
    const media = Array.from({ length: 1700 }, (_, i) => ({ conversation_id: "c1", storage_path: `p${i}` }));
    const admin = fullAdmin({ conversations: [{ id: "c1" }], media });
    (admin as { storage: unknown }).storage = { from: () => ({ remove: async (ps: string[]) => (removed.push(...ps), { error: null }) }) };
    setAdmin(admin);
    const res = await GET(req("Bearer s3cret"));
    expect((await res.json()).purged).toBe(1);
    expect(new Set(removed).size).toBe(1700);
  });

  it("200 captures that cannot be removed no longer block newer ones: the run reads on past them (sweep 2026-12-25)", async () => {
    process.env.CRON_SECRET = "s3cret";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const stuck = Array.from({ length: 200 }, (_, i) => ({ id: `s${String(i).padStart(3, "0")}`, captured_at: "2026-01-01T00:00:00+00:00" }));
    const fresh = [{ id: "n1", captured_at: "2026-02-01T00:00:00+00:00" }];
    const deleted: string[] = [];
    const cursors: string[] = [];
    const admin = fullAdmin({ conversations: [], pages: [stuck, fresh], cursors, deleted, media: [...stuck, ...fresh].map((c) => ({ conversation_id: c.id, storage_path: `p-${c.id}` })) });
    (admin as { storage: unknown }).storage = { from: () => ({ remove: async (ps: string[]) => ({ error: ps[0]?.startsWith("p-s") ? { message: "network error" } : null }) }) };
    setAdmin(admin);
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(deleted).toEqual(["n1"]);
    expect(body).toMatchObject({ purged: 1, storageErrors: 200, scanned: 201, bounded: false });
    expect(res.status).toBe(500);
    expect(cursors).toEqual(['captured_at.gt."2026-01-01T00:00:00+00:00",and(captured_at.eq."2026-01-01T00:00:00+00:00",id.gt.s199)']);
  });

  it("a run stops after its batch limit and says more may remain", async () => {
    process.env.CRON_SECRET = "s3cret";
    const pages = Array.from({ length: 12 }, (_, b) => Array.from({ length: 200 }, (_, i) => ({ id: `b${b}-${i}`, captured_at: `2026-01-${String(b + 1).padStart(2, "0")}T00:00:00+00:00` })));
    const deleted: string[] = [];
    setAdmin(fullAdmin({ conversations: [], pages, deleted, media: [] }));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body).toMatchObject({ purged: 2000, scanned: 2000, bounded: true });
  });

  it("a failed file read deletes nothing — a conversation never goes before its files (review 2026-12-14)", async () => {
    process.env.CRON_SECRET = "s3cret";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const deleted: string[] = [];
    setAdmin(fullAdmin({ conversations: [{ id: "c1" }], media: [], mediaError: { message: "boom" }, deleted }));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(deleted).toEqual([]);
  });
});
