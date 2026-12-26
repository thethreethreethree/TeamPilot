import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 51 proof (C7), setup copied from route.test.ts.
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
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const TID = "22222222-2222-4222-8222-222222222222";
const K1 = "aaaaaaaa-0000-4000-8000-000000000001";
const P = (v = PID) => ({ params: Promise.resolve({ pid: v }) });
const post = async (body: unknown, v?: string) => {
  const r = await POST(new NextRequest("https://elostate.com/api", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), P(v));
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


describe("cx51: the token", () => {
  it("C7: every tracked link gets its own unguessable token (two presses, two different 32-character tokens)", async () => {
    await post({ templateId: TID, key: K1 });
    await post({ templateId: TID, key: "aaaaaaaa-0000-4000-8000-000000000002" });
    const tokens = st.inserts.map((r) => String(r.token));
    expect(tokens).toHaveLength(2);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(new Set(tokens).size).toBe(2);
    // Not a run of one character: random bytes, not a constant.
    for (const t of tokens) expect(new Set(t).size).toBeGreaterThan(8);
  });
});
