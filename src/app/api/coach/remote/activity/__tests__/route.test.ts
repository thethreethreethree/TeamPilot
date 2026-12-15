import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn() }));
vi.mock("@/lib/coach/remote/prospectEvents", () => ({ loadProspectEvents: vi.fn() }));
const st = vi.hoisted(() => ({
  sessions: { data: [] as unknown[], error: null as unknown },
  acts: { data: [] as unknown[], error: null as unknown },
  enrol: { data: [] as unknown[], error: null as unknown },
  eqs: [] as Array<[string, unknown]>,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "not", "in", "gte", "order"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), b);
      const res = t === "coaching_sessions" ? st.sessions : t === "engage_activities" ? st.acts : st.enrol;
      b.range = async (from: number) => (res.error ? res : { data: from > 0 ? [] : res.data, error: null });
      return b;
    },
  }),
}));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { loadProspectEvents } from "@/lib/coach/remote/prospectEvents";
import { GET } from "../route";

const get = (q: string) => ({ nextUrl: new URL(`http://x/api?${q}`) }) as never;
const recent = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

beforeEach(() => {
  vi.mocked(resolveApiAuth).mockResolvedValue({ userId: "me", companyId: "c1" } as never);
  vi.mocked(listProspects).mockResolvedValue([{ id: "p1", repId: "me", name: "Acme" }] as never);
  vi.mocked(loadProspectEvents).mockResolvedValue([]);
  st.sessions = { data: [], error: null };
  st.acts = { data: [], error: null };
  st.enrol = { data: [], error: null };
  st.eqs = [];
});

describe("GET /api/coach/remote/activity (C-CI-88)", () => {
  it("merges calls, deal changes and engage steps newest first", async () => {
    st.sessions = { data: [{ id: "s1", agent_id: "me", client_label: "Intro", started_at: recent(5), ended_at: null, outcome: null }], error: null };
    vi.mocked(loadProspectEvents).mockResolvedValue([
      { id: 1, prospectId: "p1", kind: "stage", value: { status: "open" }, at: recent(200) },
      { id: 2, prospectId: "p1", kind: "stage", value: { status: "won" }, at: recent(2) },
    ]);
    st.acts = { data: [{ id: 9, enrolment_id: "e1", action: "replied", actor_id: "me", created_at: recent(1) }], error: null };
    st.enrol = { data: [{ id: "e1", prospect_id: "p1", rep_id: "me" }], error: null };
    const j = await (await GET(get("scope=mine&days=7"))).json();
    expect(j.items.map((x: { kind: string }) => x.kind)).toEqual(["engage", "deal", "call"]);
    expect(j.items[0]).toMatchObject({ action: "replied", name: "Acme" });
    expect(j.items[1]).toMatchObject({ change: "won", name: "Acme" });
    expect(j.items[2]).toMatchObject({ sessionId: "s1", inProgress: true });
    expect(st.eqs).toContainEqual(["agent_id", "me"]);
  });
  it("'mine' drops a teammate's engage step; 'team' keeps it and adds no person filter", async () => {
    st.acts = { data: [{ id: 9, enrolment_id: "e1", action: "complete_step", actor_id: "u2", created_at: recent(1) }], error: null };
    st.enrol = { data: [{ id: "e1", prospect_id: "p9", rep_id: "u2" }], error: null };
    expect((await (await GET(get("scope=mine"))).json()).items).toEqual([]);
    st.eqs = [];
    const team = await (await GET(get("scope=team"))).json();
    expect(team.items).toHaveLength(1);
    expect(st.eqs).toEqual([]);
  });
  it("a bad scope is a 400; any failed read is a 500, never a quiet feed", async () => {
    expect((await GET(get("scope=everyone"))).status).toBe(400);
    vi.mocked(listProspects).mockResolvedValueOnce(null);
    expect((await GET(get("scope=mine"))).status).toBe(500);
    vi.mocked(loadProspectEvents).mockResolvedValueOnce(null);
    expect((await GET(get("scope=mine"))).status).toBe(500);
    st.sessions = { data: null as never, error: { message: "x" } };
    expect((await GET(get("scope=mine"))).status).toBe(500);
    st.sessions = { data: [], error: null };
    st.acts = { data: null as never, error: { message: "x" } };
    expect((await GET(get("scope=mine"))).status).toBe(500);
  });
});
