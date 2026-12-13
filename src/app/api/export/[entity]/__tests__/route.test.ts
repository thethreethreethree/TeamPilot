import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/export/[entity] (review 2026-12-13). Pinned: every row is exported, past PostgREST's 1,000-row page, in the
 * entity's order then id; a deleted task stays out; a failed read is a 500, never an empty file.
 */
const st = vi.hoisted(() => ({ total: 1005, fail: false, calls: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const call: Record<string, unknown> = { table, orders: [] as string[] };
      st.calls.push(call);
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => ((call[c] = v), q);
      q.is = (c: string) => ((call.isNull = c), q);
      q.order = (c: string) => ((call.orders as string[]).push(c), q);
      q.range = async (from: number, to: number) => {
        if (st.fail) return { data: null, error: { message: "down" } };
        const n = Math.max(0, Math.min(to, st.total - 1) - from + 1);
        return { data: Array.from({ length: n }, (_, k) => ({ id: from + k, kind: "x" })), error: null };
      };
      return q;
    },
  })),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = (entity: string, format = "json") => GET(new NextRequest(`http://t/api/export/${entity}?format=${format}`), { params: Promise.resolve({ entity }) });

beforeEach(() => {
  st.total = 1005;
  st.fail = false;
  st.calls = [];
});

describe("export", () => {
  it("exports every row, past 1,000, newest first then id", async () => {
    const body = await (await get("events")).json();
    expect(body.count).toBe(1005);
    expect(st.calls[0]).toMatchObject({ table: "events", company_id: "co1", orders: ["occurred_at", "id"] });
  });
  it("tasks leave out deleted ones; dialogues read their own table", async () => {
    await get("tasks", "csv");
    expect(st.calls[0]).toMatchObject({ table: "tasks", isNull: "deleted_at" });
    st.calls = [];
    await get("dialogues");
    expect(st.calls[0]).toMatchObject({ table: "decision_dialogues" });
  });
  it("a failed read is a 500, not an empty file", async () => {
    st.fail = true;
    const r = await get("signals");
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/Couldn't export your signals/);
  });
});
