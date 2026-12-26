import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Tracked collateral on a deal (C-DEAL-69, 0603). Pinned: signed-out, a bad id and a deal the caller can't open are
 * refused; a tracked link is made only for the company's collateral, as the caller, in their company, with the library's
 * own name and link and the press's key; a press sent again finds its first link and makes no second; a press for
 * another deal is refused; personal collateral answers `personal`; a removed or changed item answers `gone`; tables not
 * there yet answer `untracked`. The deal's list counts each link's opens and names who added it.
 */
type Row = Record<string, unknown>;
const st = vi.hoisted(() => ({
  auth: { userId: "u1", companyId: "co1" } as unknown,
  deal: { id: "d" } as unknown,
  template: null as null | Row,
  links: [] as Row[],
  opens: [] as Row[],
  people: [] as Row[],
  inserts: [] as Row[],
  insertErr: null as null | { code: string; message: string },
  insertLands: false,
  failRead: "",
  failCode: "XX",
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const callerDb = {
  from: (t: string) => {
    const filters: Array<[string, unknown]> = [];
    const match = (r: Row) => filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r[c]) : r[c] === v));
    const result = () => {
      if (st.failRead === t) return { data: null, error: { code: st.failCode, message: "boom" } };
      if (t === "remote_prospects_current") return { data: st.deal, error: null };
      if (t === "email_templates_current") return { data: st.template, error: null };
      if (t === "collateral_links") return { data: st.links.filter(match), error: null };
      if (t === "collateral_link_opens") return { data: st.opens.filter(match), error: null };
      if (t === "profiles") return { data: st.people.filter(match), error: null };
      return { data: [], error: null };
    };
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = (c: string, v: unknown) => (filters.push([c, v]), b);
    b.in = (c: string, v: unknown[]) => (filters.push([c, v]), b);
    b.order = () => b;
    b.limit = async () => result();
    b.range = async () => result();
    b.maybeSingle = async () => {
      const r = result();
      return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
    };
    b.insert = async (row: Row) => {
      if (st.insertErr && st.insertLands) st.links.push({ id: "other", ...row, token: "Z".repeat(32) });
      if (st.insertErr) return { error: st.insertErr };
      st.inserts.push(row);
      st.links.push({ id: `l${st.links.length + 1}`, ...row });
      return { error: null };
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const TID = "22222222-2222-4222-8222-222222222222";
const K1 = "aaaaaaaa-0000-4000-8000-000000000001";
const P = (v = PID) => ({ params: Promise.resolve({ pid: v }) });
const get = async (v?: string) => { const r = await GET(new NextRequest("https://elostate.com/api"), P(v)); return { status: r.status, j: await r.json() }; };
const post = async (body: unknown, v?: string) => {
  const r = await POST(new NextRequest("https://preview-abc.vercel.app/api", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), P(v));
  return { status: r.status, j: await r.json() };
};
const company = () => ({ template_id: TID, kind: "collateral", is_company: true, name: "Pricing deck", link_url: "https://files.example.com/deck.pdf" });

beforeEach(() => {
  // The site's own address; requests below come in on a preview host (cross-exam round 51).
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://elostate.com");
  st.auth = { userId: "u1", companyId: "co1" };
  st.deal = { id: "d" };
  st.template = company();
  st.links = [];
  st.opens = [];
  st.people = [];
  st.inserts = [];
  st.insertErr = null;
  st.insertLands = false;
  st.failRead = "";
  st.failCode = "XX";
});

describe("POST collateral-links", () => {
  it("makes a tracked link for company collateral, as the caller, with the library's own name, link and the press's key", async () => {
    const r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(200);
    expect(r.j.name).toBe("Pricing deck");
    expect(r.j.url).toMatch(/^https:\/\/elostate\.com\/l\/[A-Za-z0-9_-]{32}$/);
    expect(st.inserts).toHaveLength(1);
    expect(st.inserts[0]).toMatchObject({ company_id: "co1", prospect_id: PID, template_id: TID, name: "Pricing deck", link_url: "https://files.example.com/deck.pdf", created_by: "u1", client_key: K1 });
    expect(r.j.url.endsWith(String(st.inserts[0]!.token))).toBe(true);
  });

  it("a press sent again finds its first link and makes no second", async () => {
    const first = await post({ templateId: TID, key: K1 });
    const again = await post({ templateId: TID, key: K1 });
    expect(again.status).toBe(200);
    expect(again.j).toMatchObject({ url: first.j.url, already: true });
    expect(st.inserts).toHaveLength(1);
  });

  it("a press whose key was used on another deal is refused", async () => {
    st.links = [{ id: "l1", token: "T".repeat(32), name: "Pricing deck", created_by: "u1", client_key: K1, prospect_id: "33333333-3333-4333-8333-333333333333" }];
    const r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(409);
    expect(st.inserts).toHaveLength(0);
  });

  it("sent twice at once: the copy that landed is given back", async () => {
    st.insertErr = { code: "23505", message: "dup" };
    st.insertLands = true;
    const r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(200);
    expect(r.j).toMatchObject({ url: `https://elostate.com/l/${"Z".repeat(32)}`, already: true });
  });

  it("personal collateral is not tracked", async () => {
    st.template = { ...company(), is_company: false };
    const r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(400);
    expect(r.j).toMatchObject({ personal: true, error: "Opens are counted only for the company's collateral." });
    expect(st.inserts).toHaveLength(0);
  });

  it("a removed item, one that is not collateral, or one changed under the write answers gone", async () => {
    for (const t of [null, { ...company(), kind: "template" }, { ...company(), link_url: "http://x.example.com" }]) {
      st.template = t;
      const r = await post({ templateId: TID, key: K1 });
      expect(r.status).toBe(404);
      expect(r.j.gone).toBe(true);
    }
    st.template = company();
    st.insertErr = { code: "42501", message: "rls" };
    const r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(409);
    expect(r.j).toMatchObject({ gone: true, error: "That collateral changed just now. Pick it again." });
  });

  it("tables not there yet, or a failed read, answer untracked", async () => {
    st.insertErr = { code: "42P01", message: "missing" };
    let r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(503);
    expect(r.j.untracked).toBe(true);
    st.insertErr = null;
    st.failRead = "email_templates_current";
    r = await post({ templateId: TID, key: K1 });
    expect(r.status).toBe(500);
    expect(r.j.untracked).toBe(true);
  });

  it("refuses signed-out, a bad id, a bad body, and a deal the caller can't open", async () => {
    st.auth = null;
    expect((await post({ templateId: TID, key: K1 })).status).toBe(401);
    st.auth = { userId: "u1", companyId: "co1" };
    expect((await post({ templateId: TID, key: K1 }, "nope")).status).toBe(404);
    expect((await post({ templateId: "x", key: K1 })).status).toBe(400);
    st.deal = null;
    expect((await post({ templateId: TID, key: K1 })).status).toBe(404);
    expect(st.inserts).toHaveLength(0);
  });
});

describe("GET collateral-links", () => {
  it("counts each link's opens and names who added it", async () => {
    st.links = [
      { id: "l1", prospect_id: PID, name: "Pricing deck", created_by: "u1", created_at: "2026-12-20T10:00:00Z" },
      { id: "l2", prospect_id: PID, name: "Case study", created_by: "u2", created_at: "2026-12-19T10:00:00Z" },
      { id: "l3", prospect_id: PID, name: "Old deck", created_by: "u3", created_at: "2026-12-18T10:00:00Z" },
    ];
    st.opens = [
      { link_id: "l1", opened_at: "2026-12-21T09:00:00Z" },
      { link_id: "l1", opened_at: "2026-12-20T12:00:00Z" },
      { link_id: "l1", opened_at: "2026-12-22T08:00:00Z" },
    ];
    st.people = [{ id: "u2", full_name: "Dana Rep" }];
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.j.available).toBe(true);
    expect(r.j.links).toEqual([
      expect.objectContaining({ id: "l1", by: "you", opens: 3, firstOpen: "2026-12-20T12:00:00Z", lastOpen: "2026-12-22T08:00:00Z" }),
      expect.objectContaining({ id: "l2", by: "Dana Rep", opens: 0, firstOpen: null, lastOpen: null }),
      expect.objectContaining({ id: "l3", by: "a teammate", opens: 0 }),
    ]);
  });

  it("no tables yet reads as not available; a failed read says so", async () => {
    st.failRead = "collateral_links";
    st.failCode = "42P01";
    expect((await get()).j).toEqual({ available: false, links: [] });
    st.failCode = "XX";
    const r = await get();
    expect(r.status).toBe(500);
    st.failRead = "collateral_link_opens";
    st.links = [{ id: "l1", prospect_id: PID, name: "Pricing deck", created_by: "u1", created_at: "2026-12-20T10:00:00Z" }];
    expect((await get()).status).toBe(500);
  });
});
