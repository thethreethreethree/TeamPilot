import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Saving a report, scheduling it and adding a dunning-ladder step insert into tables whose company_id is
 * `not null` with no default (migrations 0171, 0172, 0159). Review 2026-12-21: none of the three named it,
 * so every create failed the not-null check. Each insert must carry the caller's company.
 */
const st = vi.hoisted(() => ({ inserts: [] as Array<{ table: string; row: Record<string, unknown> }>, company: "co-A" as string | null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => st.company }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        st.inserts.push({ table, row });
        const done = { data: { id: "new1" }, error: null };
        return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => done }) });
      },
    }),
  })),
}));

import { POST as saveReport } from "../route";
import { POST as schedule } from "../schedules/route";
import { PUT as addStep } from "../../ar/dunning/route";

const req = (body: unknown, method = "POST") =>
  new NextRequest("http://x/api/finance", { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => { st.inserts = []; st.company = "co-A"; });

describe("finance creates name the company", () => {
  it("saving a report", async () => {
    const r = await saveReport(req({ action: "save", name: "Spend", measure: "net", groupBy: "account", period: "this_month" }));
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([expect.objectContaining({ table: "fin_report_definitions", row: expect.objectContaining({ company_id: "co-A" }) })]);
  });
  it("scheduling a report", async () => {
    const r = await schedule(req({
      action: "schedule", reportId: "11111111-1111-4111-8111-111111111111",
      recipientId: "22222222-2222-4222-8222-222222222222", cadence: "monthly", nextRunOn: "2027-01-05",
    }));
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([expect.objectContaining({ table: "fin_report_schedules", row: expect.objectContaining({ company_id: "co-A" }) })]);
  });
  it("adding a dunning-ladder step", async () => {
    const r = await addStep(req({ action: "policy", stage: 1, daysOverdue: 7, label: "Friendly reminder" }, "PUT"));
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([expect.objectContaining({ table: "fin_dunning_policies", row: expect.objectContaining({ company_id: "co-A" }) })]);
  });
  it("no company means nothing is written", async () => {
    st.company = null;
    expect((await saveReport(req({ action: "save", name: "Spend", measure: "net", groupBy: "account", period: "this_month" }))).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
