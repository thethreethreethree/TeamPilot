import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
vi.mock("@/lib/coach/remote/libraryItemAccess", () => ({ libraryItemAccess: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { libraryItemAccess } from "@/lib/coach/remote/libraryItemAccess";
import { GET, POST } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
let tables: Record<string, unknown[]>;
let filters: Array<{ table: string; col: string; val: unknown }>;
let inserted: Array<{ table: string; row: Record<string, unknown> }>;
let failTable: string | null;

function fakeAdmin() {
  return {
    from(table: string) {
      const res = () => (failTable === table ? { data: null, error: { message: "boom" } } : { data: tables[table] ?? [], error: null });
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.order = () => chain;
      chain.in = () => chain;
      chain.eq = (col: string, val: unknown) => { filters.push({ table, col, val }); return chain; };
      chain.range = async () => res();
      chain.insert = (row: Record<string, unknown>) => {
        inserted.push({ table, row });
        return { select: () => ({ single: async () => (failTable === table ? { data: null, error: { message: "boom" } } : { data: { id: "c9", created_at: "2026-12-13T10:00:00Z" }, error: null }) }) };
      };
      return chain;
    },
  };
}
const ctx = { params: Promise.resolve({ itemId: ITEM }) };
const get = () => GET(new Request(`https://x.test/api/coach/remote/library/${ITEM}/comments`) as never, ctx);
const post = (body: unknown) =>
  POST(new Request(`https://x.test/api/coach/remote/library/${ITEM}/comments`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }) as never, { params: Promise.resolve({ itemId: ITEM }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asMock(resolveApiAuth).mockResolvedValue({ userId: "peer", companyId: "co1" });
  asMock(libraryItemAccess).mockResolvedValue({ ok: true, item: { id: ITEM, folder_id: "f1", session_id: "s1", snippet_id: null, rep_id: "john" } });
  filters = [];
  inserted = [];
  failTable = null;
  tables = {
    library_item_comments: [
      { id: "c1", author_id: "lead", body: "Great pause before the price", created_at: "2026-12-12T09:00:00Z" },
      { id: "c2", author_id: "peer", body: "Trying this tomorrow", created_at: "2026-12-12T10:00:00Z" },
    ],
    profiles: [{ id: "lead", full_name: "Dana Lead" }, { id: "peer", full_name: "Pat Peer" }],
  };
  asMock(createAdminClient).mockReturnValue(fakeAdmin());
});

describe("reading comments", () => {
  it("lists them in order with author names, marks the viewer's own, pinned to the company", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const w = await res.json();
    expect(w.comments.map((c: { body: string }) => c.body)).toEqual(["Great pause before the price", "Trying this tomorrow"]);
    expect(w.comments[0]).toMatchObject({ author: "Dana Lead", mine: false });
    expect(w.comments[1]).toMatchObject({ mine: true });
    expect(filters).toContainEqual({ table: "library_item_comments", col: "company_id", val: "co1" });
    expect(filters).toContainEqual({ table: "profiles", col: "company_id", val: "co1" });
  });

  it("is 404 for anyone who can't play the item, and reads nothing", async () => {
    asMock(libraryItemAccess).mockResolvedValue({ ok: false });
    const res = await get();
    expect(res.status).toBe(404);
    expect(filters.some((f) => f.table === "library_item_comments")).toBe(false);
  });

  it("is 500, never an empty list, when the access read fails or the comments read fails", async () => {
    asMock(libraryItemAccess).mockRejectedValueOnce(new Error("down"));
    expect((await get()).status).toBe(500);
    failTable = "library_item_comments";
    expect((await get()).status).toBe(500);
  });

  it("is 401 signed out", async () => {
    asMock(resolveApiAuth).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });
});

describe("adding a comment", () => {
  it("saves it as the caller in the caller's company and audits the length, never the words", async () => {
    const res = await post({ body: "  Nice recovery on the objection  " });
    expect(res.status).toBe(201);
    expect((await res.json()).comment).toMatchObject({ body: "Nice recovery on the objection", mine: true });
    expect(inserted).toEqual([{ table: "library_item_comments", row: { company_id: "co1", item_id: ITEM, author_id: "peer", body: "Nice recovery on the objection" } }]);
    const audit = asMock(recordAudit).mock.calls[0]?.[1];
    expect(audit).toMatchObject({ action: "library.comment", objectId: ITEM, meta: { length: 30 } });
    expect(JSON.stringify(audit)).not.toContain("recovery");
  });

  it("refuses an empty, over-long or malformed body before touching the item", async () => {
    for (const b of [{ body: "   " }, { body: "x".repeat(1001) }, { body: 5 }, "not json"]) {
      expect((await post(b)).status).toBe(400);
    }
    expect(asMock(libraryItemAccess)).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it("is 404 and writes nothing for someone who can't play the item", async () => {
    asMock(libraryItemAccess).mockResolvedValue({ ok: false });
    expect((await post({ body: "hi" })).status).toBe(404);
    expect(inserted).toEqual([]);
    expect(asMock(recordAudit)).not.toHaveBeenCalled();
  });

  it("is 500 and unaudited when the insert fails", async () => {
    failTable = "library_item_comments";
    expect((await post({ body: "hi" })).status).toBe(500);
    expect(asMock(recordAudit)).not.toHaveBeenCalled();
  });
});
