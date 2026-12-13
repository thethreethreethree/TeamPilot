import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set<string>()) }));

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { GET } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const REP = "11111111-1111-4111-8111-111111111111";

type Rows = Record<string, unknown[]>;
let tables: Rows;
let filters: Array<{ table: string; col: string; val: unknown }>;
let errorOn: string | null;

function fakeAdmin() {
  return {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      const result = () => (errorOn === table ? { data: null, error: { message: "down" } } : { data: tables[table] ?? [], error: null });
      for (const m of ["select", "in", "neq", "not", "gte", "order"]) chain[m] = (col: string, val: unknown) => { if (m === "in") filters.push({ table, col, val }); return chain; };
      chain.eq = (col: string, val: unknown) => { filters.push({ table, col, val }); return chain; };
      chain.range = async () => result();
      chain.maybeSingle = async () => { const r = result(); return { data: r.data ? (r.data as unknown[])[0] ?? null : null, error: r.error }; };
      return chain;
    },
  };
}

const call = (id: string) => ({ id, started_at: "2026-12-01T10:00:00Z" });
const obj = (session_id: string, category: string, seq: number, handled: boolean) => ({ id: seq, session_id, rep_id: REP, transcript_version: 1, category, seq, handled });
const get = (id = REP) => GET(new Request(`https://x.test/api/coach/remote/peers/${id}`) as never, { params: Promise.resolve({ repId: id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asMock(resolveApiAuth).mockResolvedValue({ userId: "viewer", companyId: "co1" });
  asMock(hiddenFrom).mockResolvedValue(new Set<string>());
  filters = [];
  errorOn = null;
  tables = {
    profiles: [{ id: REP, full_name: "John Rep" }],
    coaching_sessions: [call("s1"), call("s2"), call("s3")],
    call_objection_reads: ["s1", "s2", "s3"].map((s, i) => ({ id: i, session_id: s, transcript_version: 1, status: "read" })),
    call_objections: [
      obj("s1", "price", 1, false), obj("s2", "price", 2, false), obj("s3", "price", 3, true),
      obj("s1", "timing", 4, true), obj("s2", "timing", 5, true), obj("s3", "timing", 6, true),
    ],
  };
  asMock(createAdminClient).mockReturnValue(fakeAdmin());
});

describe("a teammate's objection strengths", () => {
  it("returns what they struggle with and what they handle well, as labels and rates", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("John Rep");
    expect(body.struggle.map((t: { type: string }) => t.type)).toEqual(["price"]);
    expect(body.well.map((t: { type: string }) => t.type)).toEqual(["timing"]);
  });
  it("never sends a call id, a line or an example: their calls reach a peer only as approved clips", async () => {
    const wire = JSON.stringify(await (await get()).json());
    expect(wire).not.toMatch(/"s1"|"s2"|"s3"|examples|sessionId|"seq"/);
  });
  it("pins every read to the caller's company", async () => {
    await get();
    for (const t of ["profiles", "coaching_sessions", "call_objection_reads", "call_objections"]) {
      expect(filters).toContainEqual({ table: t, col: "company_id", val: "co1" });
    }
  });
  it("leaves out their private calls and calls hidden from the viewer", async () => {
    asMock(hiddenFrom).mockResolvedValue(new Set(["s1", "s2", "s3"]));
    const body = await (await get()).json();
    expect(asMock(hiddenFrom).mock.calls[0]![2]).toBe("viewer");
    expect(body.calls).toBe(0);
    expect(body.struggle).toEqual([]);
    expect(body.well).toEqual([]);
  });
  it("is a 404 for someone outside the company, not an empty profile", async () => {
    tables.profiles = [];
    expect((await get()).status).toBe(404);
  });
  it("refuses a malformed id before reading", async () => {
    expect((await get("nope")).status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("refuses an anonymous caller", async () => {
    asMock(resolveApiAuth).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });
  it("a failed read is a 500 that names nothing, not an empty profile", async () => {
    errorOn = "call_objections";
    const res = await get();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("down");
  });
});
