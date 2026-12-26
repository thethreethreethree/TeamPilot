import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
type Res = { data: unknown; error: unknown };
const st = vi.hoisted(() => ({ reads: {} as Record<string, Res>, insertErr: null as unknown, inserted: [] as unknown[] }));
const client = vi.hoisted(() => () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      let lim = Infinity;
      for (const m of ["select", "eq", "not", "order"]) b[m] = () => b;
      b.limit = (n: number) => ((lim = n), b);
      b.range = async (a: number, z: number) => {
        const r = st.reads[t]!;
        return Array.isArray(r.data) ? { data: r.data.slice(a, z + 1), error: r.error } : r;
      };
      b.maybeSingle = async () => st.reads[t];
      b.then = (r: (v: unknown) => unknown) => {
        const x = st.reads[t]!;
        return r(Array.isArray(x.data) ? { data: x.data.slice(0, lim), error: x.error } : x);
      };
      b.insert = async (row: unknown) => (st.inserted.push(row), { error: st.insertErr });
      return b;
    },
  }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { GET, PUT } from "../route";

const put = (body: unknown) => new Request("http://x/api", { method: "PUT", body: JSON.stringify(body) }) as never;
const get = () => new Request("http://x/api") as never;

beforeEach(() => {
  vi.mocked(requireSalesCoachManager).mockResolvedValue({ userId: "m1", companyId: "co1" });
  st.reads = {
    training_scenarios: { data: { id: "s1", retired_at: null }, error: null },
    training_scenario_stages_current: { data: [{ scenario_id: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage_label: "Demo", stage_label_now: "Demo" }], error: null },
    remote_prospects_current: { data: [{ stage_label: "Demo" }, { stage_label: "Demo" }, { stage_label: "demo" }, { stage_label: "Close" }], error: null },
    deal_stage_list_current: { data: null, error: null },
  };
  st.insertErr = null;
  st.inserted = [];
});

describe("scenario stages route", () => {
  it("managers only", async () => {
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    expect((await GET(get())).status).toBe(403);
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Demo", on: true }))).status).toBe(403);
  });
  it("GET returns the tags and the stage names in use", async () => {
    expect(await (await GET(get())).json()).toEqual({ available: true, tags: [{ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", label: "Demo" }], stages: ["Close", "Demo"] });
  });
  it("GET offers the company's own stage list first (0371), then other names in use", async () => {
    st.reads.deal_stage_list_current = { data: { stages: [{ name: "Discovery", kind: "open" }, { name: "Demo", kind: "open" }] }, error: null };
    expect((await (await GET(get())).json()).stages).toEqual(["Discovery", "Demo", "Close"]);
  });
  it("GET says so when 0310 is not applied, and 500s on any other failure", async () => {
    st.reads.training_scenario_stages_current = { data: null, error: { code: "42P01", message: "missing" } };
    expect(await (await GET(get())).json()).toMatchObject({ available: false });
    st.reads.training_scenario_stages_current = { data: null, error: { code: "XX000", message: "x" } };
    expect((await GET(get())).status).toBe(500);
  });
  it("PUT appends an event with the normalised key", async () => {
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "  Demo   Booked ", on: true }))).status).toBe(200);
    expect(st.inserted[0]).toEqual({ company_id: "co1", scenario_id: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage_label: "Demo Booked", stage_key: "demo booked", is_on: true, set_by: "m1" });
  });
  it("PUT refuses a bad body, an unknown scenario, and tagging a retired one", async () => {
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "", on: true }))).status).toBe(400);
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Demo" }))).status).toBe(400);
    st.reads.training_scenarios = { data: null, error: null };
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Demo", on: true }))).status).toBe(404);
    st.reads.training_scenarios = { data: { id: "s1", retired_at: "2026-11-01" }, error: null };
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Demo", on: true }))).status).toBe(409);
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Demo", on: false }))).status).toBe(200); // untagging a retired one is fine
  });
  // 0447/0448: after "Discovery" was renamed "Qualify", a tag set under "Discovery" shows as Qualify (the old-named row is
  // listed last on purpose: a reader of stage_label would show "Discovery"); untagging writes one off event for Qualify.
  it("a tag set before a rename shows by the new name, once, and untagging switches it off", async () => {
    st.reads.training_scenario_stages_current = { data: [{ scenario_id: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage_label: "Qualify", stage_label_now: "Qualify" }, { scenario_id: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage_label: "Discovery", stage_label_now: "Qualify" }], error: null };
    expect((await (await GET(get())).json()).tags).toEqual([{ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", label: "Qualify" }]);
    expect((await PUT(put({ scenarioId: "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c", stage: "Qualify", on: false }))).status).toBe(200);
    expect(st.inserted).toEqual([expect.objectContaining({ stage_key: "qualify", is_on: false })]); // 0448: the view groups by stage, so this off event covers the old-named tag; a "Discovery" row would hit a new stage of that name;
  });

  it("a scenario id that is not a uuid is not found (404), never a 500 from the database", async () => {
    expect((await PUT(put({ scenarioId: "s1", stage: "Demo", on: true }))).status).toBe(404);
  });
  it("GET returns a tag past the first 1,000 (every tag is read)", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ scenario_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, stage_label: "Demo", stage_label_now: "Demo" }));
    st.reads.training_scenario_stages_current = { data: rows, error: null };
    const j = await (await GET(get())).json();
    expect(j.tags.length).toBe(1200);
    expect(JSON.stringify(j.tags)).toContain(rows[1199]!.scenario_id);
  });
});
