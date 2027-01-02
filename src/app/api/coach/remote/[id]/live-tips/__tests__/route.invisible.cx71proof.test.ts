import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 71 (commit 769032bd0). The round-70 fix refuses a tip that is blank after removing \s and
 * U+200B-U+200D, U+2060, U+FEFF, and a tip holding C0 controls. Other characters that render as nothing pass and are
 * stored, so the rep's card mid-call shows a blank tip: U+3164 HANGUL FILLER, U+2800 BRAILLE BLANK, U+00AD SOFT HYPHEN,
 * U+200E/U+200F direction marks, U+202A-U+202E and U+2066-U+2069 bidi controls, U+034F, U+115F/U+1160, U+FFA0.
 * And a lone UTF-16 surrogate (valid in a JS string, sent by the API) can't be stored by Postgres (json/jsonb reject
 * "\ud800"), so, like the NUL this round fixed, every send fails and the box says "It is kept here; try again".
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
const h = vi.hoisted(() => ({
  rows: [] as unknown[] | null,
  rowsErr: null as null | { message: string },
  people: [{ id: "mgr1", full_name: "Mara Manager" }] as unknown[],
  byKey: null as unknown,
  byKeyErr: null as null | { message: string },
  byKeyAfter: null as unknown,
  written: [] as Array<{ row: Record<string, unknown>; opts: unknown }>,
  writeErr: null as null | { message: string },
  noted: true as boolean | "fail",
  calls: [] as Array<[string, string, unknown[]]>,
}));
function chain(table: string, who: string, result: () => { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) {
    q[m] = (...a: unknown[]) => {
      h.calls.push([`${who}:${table}`, m, a]);
      return q;
    };
  }
  q.maybeSingle = async () => result();
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (t: string) => chain(t, "caller", () => ({ data: h.rows, error: h.rowsErr })) }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      if (t === "profiles") return chain(t, "admin", () => ({ data: h.people, error: null }));
      const q = chain(t, "admin", () => {
        const data = h.written.length ? h.byKeyAfter : h.byKey;
        return { data, error: h.byKeyErr };
      });
      q.upsert = async (row: Record<string, unknown>, opts: unknown) => {
        if (!h.writeErr) h.written.push({ row, opts });
        return { error: h.writeErr };
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  liveListenNoted: vi.fn(async () => {
    if (h.noted === "fail") throw new Error("boom");
    return h.noted;
  }),
}));

import { getSession } from "@/lib/data/salesCoach";
import { POST } from "../route";

const KEY = "5b3c1d2e-aaaa-4bbb-8ccc-0123456789ab";
const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const req = (method: string, body?: unknown) => {
  const r = new Request("http://t/api/coach/remote/s1/live-tips", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const P = { params: Promise.resolve({ id: "s1" }) };
const row = (o: Partial<Record<string, unknown>> = {}) => ({ id: 7, sender_id: "mgr1", body: "Ask about their timeline", created_at: "2027-01-02T10:00:00Z", client_key: KEY, ...o });

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  h.rows = [];
  h.rowsErr = null;
  h.people = [{ id: "mgr1", full_name: "Mara Manager" }];
  h.byKey = null;
  h.byKeyErr = null;
  h.byKeyAfter = row();
  h.written = [];
  h.writeErr = null;
  h.noted = true;
  h.calls = [];
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});


describe("cross-exam round 71: other blank or unstorable tips are refused up front", () => {
  for (const [name, text] of [
    ["HANGUL FILLER", "\u3164\u3164"],
    ["BRAILLE BLANK", "\u2800"],
    ["SOFT HYPHEN", "\u00ad\u00ad"],
    ["direction marks", "\u200e\u200f"],
    ["bidi isolates", "\u2066\u2069"],
  ] as const) {
    it(`a tip of only ${name} is a 400 and writes nothing`, async () => {
      const r = await POST(req("POST", { text, key: KEY }), P);
      expect(r.status).toBe(400);
      expect(h.written).toEqual([]);
    });
  }
  it("a tip holding a lone surrogate is a 400 and writes nothing", async () => {
    const r = await POST(req("POST", '{"text":"Ask about pricing \\ud83d","key":"' + KEY + '"}'), P);
    expect(r.status).toBe(400);
    expect(h.written).toEqual([]);
  });
});
