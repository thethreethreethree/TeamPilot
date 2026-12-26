import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/element-resources (0416; Phase 14b, Gong F15.16). Pins: anyone in the company reads; only a manager
 * writes, through their own access; the element must be on the phone & video rubric; links are https or in-app; at most
 * five per element; removing writes a retired row with the same key (append-only).
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ manager: true }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (auth.manager ? { userId: "u1", companyId: "co1" } : null))));

const db = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, inserted: [] as Array<Record<string, unknown>> }));
const client = {
  from: () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) b[m] = () => b;
    b.range = async (f: number, t: number) => ({ data: db.rows.slice(f, t + 1), error: null });
    b.insert = async (row: Record<string, unknown>) => {
      db.inserted.push(row);
      db.rows.push({ id: db.rows.length + 1, created_at: `2026-11-30T0${db.rows.length}:00:00Z`, ...row });
      return { error: null };
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET, POST } from "../route";

const post = (body: unknown) => POST(new Request("http://x/api/coach/remote/element-resources", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never);
const add = (over: Record<string, unknown> = {}) => post({ kind: "add", elementId: "disc.currentBill", title: "Getting the bill figure", url: "https://example.com/bill", ...over });

beforeEach(() => {
  auth.manager = true;
  db.rows = [];
  db.inserted = [];
});

describe("learning resources on the scorecard", () => {
  it("a manager attaches one; it stands", async () => {
    const r = await add();
    expect(r.status).toBe(200);
    expect(db.inserted[0]).toMatchObject({ company_id: "co1", element_id: "disc.currentBill", title: "Getting the bill figure", url: "https://example.com/bill", retired: false, actor_id: "u1" });
    expect((await r.json()).resources).toHaveLength(1);
  });
  it("a rep can read but not write", async () => {
    await add();
    auth.manager = false;
    expect((await add()).status).toBe(403);
    const g = await (await GET(new Request("http://x") as never)).json();
    expect(g).toMatchObject({ available: true, canEdit: false });
    expect(g.resources).toHaveLength(1);
  });
  it("refuses an element not on the rubric, a bad link, an empty title", async () => {
    expect((await add({ elementId: "disc.madeUp" })).status).toBe(400);
    expect((await add({ url: "javascript:alert(1)" })).status).toBe(400);
    expect((await add({ title: "  " })).status).toBe(400);
    expect(db.inserted).toEqual([]);
  });
  it("at most five per element", async () => {
    for (let i = 0; i < 5; i++) expect((await add({ title: `R${i}` })).status).toBe(200);
    expect((await add({ title: "R5" })).status).toBe(409);
    expect((await add({ elementId: "close.simple" })).status).toBe(200);
  });
  it("removing writes a retired row with the same key; it's gone after", async () => {
    await add();
    const key = String(db.inserted[0]!.resource_key);
    const j = await (await post({ kind: "remove", key })).json();
    expect(db.inserted[1]).toMatchObject({ resource_key: key, retired: true, element_id: "disc.currentBill" });
    expect(j.resources).toEqual([]);
    expect((await post({ kind: "remove", key })).status).toBe(404);
  });
});

describe("0453: resources on the in-person scorecard too", () => {
  it("an in-person element takes a resource, stored with its scorecard; the phone & video one is the default", async () => {
    expect((await add({ rubric: "in_person", elementId: "intro.trucks" })).status).toBe(200);
    expect(db.inserted.at(-1)).toMatchObject({ rubric: "in_person", element_id: "intro.trucks" });
    expect((await add()).status).toBe(200);
    expect(db.inserted.at(-1)).toMatchObject({ rubric: "remote", element_id: "disc.currentBill" });
    const j = await (await GET(new Request("http://x/api") as never)).json();
    expect(j.resources.map((r: { rubric: string; elementId: string }) => `${r.rubric}:${r.elementId}`)).toEqual(["in_person:intro.trucks", "remote:disc.currentBill"]);
  });
  it("an element of the other scorecard is refused", async () => {
    expect((await add({ rubric: "in_person", elementId: "intro.reasonForCall" })).status).toBe(400); // phone & video only
    expect((await add({ elementId: "intro.trucks" })).status).toBe(400); // in person only
    expect((await add({ rubric: "door", elementId: "intro.who" })).status).toBe(400);
    expect(db.inserted).toEqual([]);
  });
  it("five per element counts each scorecard apart: the same id on the other scorecard is a different element", async () => {
    for (let i = 0; i < 5; i++) expect((await add({ elementId: "intro.who", title: `r${i}` })).status).toBe(200);
    expect((await add({ elementId: "intro.who", title: "sixth" })).status).toBe(409);
    expect((await add({ rubric: "in_person", elementId: "intro.who", title: "door one" })).status).toBe(200);
  });
  it("removing keeps the resource's scorecard on the retired row", async () => {
    await add({ rubric: "in_person", elementId: "intro.trucks" });
    const key = String(db.inserted[0]!.resource_key);
    expect((await post({ kind: "remove", key })).status).toBe(200);
    expect(db.inserted.at(-1)).toMatchObject({ rubric: "in_person", retired: true, resource_key: key });
  });
});
