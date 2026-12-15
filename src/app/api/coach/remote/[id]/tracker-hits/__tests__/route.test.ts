import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/:id/tracker-hits (review 2026-12-15): hits on the call's CURRENT transcript only — a repair whose
 * new version has no hits shows none, not the old version's chips — and every hit is read, past 1,000.
 */
const st = vi.hoisted(() => ({
  version: [{ version: 2 }] as unknown[] | null,
  versionError: null as null | { message: string },
  hits: [] as Array<Record<string, unknown>>,
  hitsError: null as null | { message: string; code?: string },
  asked: [] as Array<{ table: string; eqs: Array<[string, unknown]> }>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const rec = { table, eqs: [] as Array<[string, unknown]> };
      st.asked.push(rec);
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.eq = (c: string, v: unknown) => (rec.eqs.push([c, v]), q);
      q.limit = async () => (st.versionError ? { data: null, error: st.versionError } : { data: st.version, error: null });
      q.range = async (from: number, to: number) => {
        if (st.hitsError) return { data: null, error: st.hitsError };
        const v = rec.eqs.find(([c]) => c === "transcript_version")?.[1];
        return { data: st.hits.filter((h) => h.transcript_version === v).slice(from, to + 1), error: null };
      };
      return q;
    },
  }),
}));
import { GET } from "../route";

const CALL = "11111111-1111-4111-8111-111111111111";
const get = () => GET(new Request("http://x") as never, { params: Promise.resolve({ id: CALL }) });
const hit = (v: number, seq: number) => ({ tracker_id: "t1", seq, at_ms: seq * 1000, speaker: "customer", matched: "Comcast", transcript_version: v, keyword_trackers: { name: "Competitors", kind: "keyword" } });

beforeEach(() => {
  st.version = [{ version: 2 }];
  st.versionError = null;
  st.hits = [];
  st.hitsError = null;
  st.asked = [];
});

describe("tracker hits", () => {
  it("only the current version's hits", async () => {
    st.hits = [hit(1, 3), hit(2, 5)];
    const j = await (await get()).json();
    expect(j.hits.map((h: { atMs: number }) => h.atMs)).toEqual([5000]);
  });
  it("a repair whose new version has no hits shows none — never the old version's chips", async () => {
    st.hits = [hit(1, 3), hit(1, 4)];
    expect((await (await get()).json()).hits).toEqual([]);
  });
  it("a call with no transcript has no hits; a version stored as null reads as 1, as the scan stores it", async () => {
    st.version = [];
    expect((await (await get()).json()).hits).toEqual([]);
    st.version = [{ version: null }];
    st.hits = [hit(1, 2)];
    expect((await (await get()).json()).hits).toHaveLength(1);
  });
  it("every hit is read, past PostgREST's 1,000", async () => {
    st.hits = Array.from({ length: 1200 }, (_, i) => hit(2, i));
    expect((await (await get()).json()).hits).toHaveLength(1200);
  });
  it("a failed version or hits read is 500, never 'no hits'", async () => {
    st.versionError = { message: "down" };
    expect((await get()).status).toBe(500);
    st.versionError = null;
    st.hitsError = { message: "down" };
    expect((await get()).status).toBe(500);
  });
});
