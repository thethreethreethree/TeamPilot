import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * What reps see (0497; 2026-12-13 revision): anyone in the company reads the latest set; only an admin changes it, by
 * appending a row with an audit row; an unknown key is refused, never dropped; before 0497 it says so.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
const db = vi.hoisted(() => ({ inserts: [] as unknown[], eqs: [] as unknown[], read: { data: [] as unknown[], error: null as unknown }, insertError: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.order = () => b;
      b.eq = (c: string, v: unknown) => (db.eqs.push([c, v]), b);
      b.limit = async () => db.read;
      b.insert = async (row: unknown) => (db.inserts.push(row), { error: db.insertError });
      return b;
    },
  }),
}));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { GET, PUT } from "../route";

const ADMIN = { userId: "u-ceo", companyId: "co1", role: "CEO", isAdmin: true };
const REP = { userId: "u-rep", companyId: "co1", role: "staff", isAdmin: false };
const put = (body: unknown) => new Request("http://x/api", { method: "PUT", body: JSON.stringify(body) }) as never;
const get = () => new Request("http://x/api") as never;

beforeEach(() => {
  db.inserts = [];
  db.eqs = [];
  db.read = { data: [], error: null };
  db.insertError = null;
  vi.mocked(recordAudit).mockClear();
});

describe("rep-features route", () => {
  it("GET: no row shows nothing extra; the latest row is read for the caller's company, unknown keys dropped", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(REP as never);
    expect(await (await GET(get())).json()).toMatchObject({ shown: [], canManage: false });
    db.read = { data: [{ shown: ["search", "bogus", "accounts"], created_at: "2026-12-13T10:00:00Z" }], error: null };
    expect(await (await GET(get())).json()).toMatchObject({ shown: ["accounts", "search"] });
    expect(db.eqs).toContainEqual(["company_id", "co1"]);
  });
  it("GET before 0497 says so and shows nothing extra; another read failure is a 500", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(ADMIN as never);
    db.read = { data: null as never, error: { code: "42P01", message: "missing" } };
    expect(await (await GET(get())).json()).toMatchObject({ shown: [], notReady: expect.stringContaining("on this account yet") });
    db.read = { data: null as never, error: { code: "XX000", message: "boom" } };
    expect((await GET(get())).status).toBe(500);
  });
  it("PUT: a rep is refused; nothing is written", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(REP as never);
    expect((await PUT(put({ shown: ["accounts"] }))).status).toBe(403);
    expect(db.inserts).toHaveLength(0);
  });
  it("PUT: an admin appends a row for their company, with an audit row", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(ADMIN as never);
    const r = await PUT(put({ shown: ["search", "accounts", "search"] }));
    expect(await r.json()).toEqual({ shown: ["accounts", "search"] });
    expect(db.inserts).toEqual([{ company_id: "co1", shown: ["accounts", "search"], set_by: "u-ceo" }]);
    expect(vi.mocked(recordAudit).mock.calls[0]![1]).toMatchObject({ action: "rep_features.set", meta: { shown: ["accounts", "search"] } });
  });
  it("PUT: an unknown key or a non-list is a 400, never dropped quietly", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(ADMIN as never);
    expect((await PUT(put({ shown: ["accounts", "trackers"] }))).status).toBe(400);
    expect((await PUT(put({ shown: "accounts" }))).status).toBe(400);
    expect(db.inserts).toHaveLength(0);
  });
  it("PUT before 0497 is a 503 that names the migration", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue(ADMIN as never);
    db.insertError = { code: "PGRST205", message: "missing" };
    const r = await PUT(put({ shown: [] }));
    expect(r.status).toBe(503);
    expect((await r.json()).error).toContain("on this account yet");
  });
});
