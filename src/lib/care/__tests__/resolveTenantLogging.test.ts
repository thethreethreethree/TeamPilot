import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The widget traffic panel reads the latest 50 load events. The presence heartbeat (every 20 s) asks the resolver not
 * to log a successful lookup, so wrong-origin attempts stay visible; refusals are always logged (review 2026-12-21).
 */
const inserts: Array<Record<string, unknown>> = [];
const st = vi.hoisted(() => ({ origins: ["https://shop.example"] as string[] }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    let table = "";
    q.from = (t: string) => ((table = t), q);
    for (const m of ["select", "eq", "limit", "order"]) q[m] = () => q;
    q.insert = async (row: Record<string, unknown>) => (table === "care_widget_load_events" && inserts.push(row), { error: null });
    q.maybeSingle = async () => ({ data: { company_id: "co1", active: true, allowed_origins: st.origins }, error: null });
    q.single = q.maybeSingle;
    return q;
  },
}));

import { resolveCareTenantByEmbedToken } from "../config";

beforeEach(() => {
  inserts.length = 0;
});

describe("resolveCareTenantByEmbedToken logging", () => {
  it("logs a successful load by default", async () => {
    const r = await resolveCareTenantByEmbedToken({ embedToken: "t", origin: "https://shop.example", userAgent: null });
    expect(r.ok).toBe(true);
    expect(inserts.map((i) => i.result)).toEqual(["ok"]);
  });
  it("does not log a success when asked not to", async () => {
    await resolveCareTenantByEmbedToken({ embedToken: "t", origin: "https://shop.example", userAgent: null, logSuccess: false });
    expect(inserts).toEqual([]);
  });
  it("still logs a refusal when asked not to log success", async () => {
    await resolveCareTenantByEmbedToken({ embedToken: "t", origin: "https://evil.example", userAgent: null, logSuccess: false });
    expect(inserts.map((i) => i.result)).toEqual(["origin_rejected"]);
  });
});
