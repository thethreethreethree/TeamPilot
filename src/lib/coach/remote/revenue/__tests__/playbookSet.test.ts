import { describe, it, expect } from "vitest";
import { loadDealPlaybook, loadPlaybookSet, playbookFor, playbookIds, toPlaybookSet, PlaybookReadError } from "../playbookSet";

/**
 * 0511 (C-ENAB-50): a deal reads its own type's playbook when the company set one, else the default. Pinned: an unknown
 * type is never read as the default; a failed read throws with the database's code, never "no playbook".
 */
const el = [{ letter: "B", name: "Budget", question: "?" }];
const rows = [
  { id: 1, key: "bant", name: "BANT", elements: el, deal_type: null },
  { id: 2, key: "renew", name: "Renewal check", elements: el, deal_type: "renewal" },
  { id: 3, key: "odd", name: "Odd", elements: el, deal_type: "partner" },
];

describe("playbookFor", () => {
  const set = toPlaybookSet(rows);
  it("a typed deal with its own playbook reads it; any other reads the default", () => {
    expect(playbookFor(set, "renewal")?.name).toBe("Renewal check");
    expect(playbookFor(set, "upsell")?.name).toBe("BANT");
    expect(playbookFor(set, null)?.name).toBe("BANT");
  });
  it("an unknown type is ignored, never taken as the default", () => {
    expect(set.fallback?.id).toBe(1);
    expect(set.byType.size).toBe(1);
    expect(playbookIds(set)).toEqual([1, 2]);
  });
  it("no default and no own playbook is none", () => {
    const only = toPlaybookSet([rows[1]!]);
    expect(playbookFor(only, "upsell")).toBeNull();
    expect(playbookFor(only, "renewal")?.dealType).toBe("renewal");
  });
});

type Res = { data: unknown; error: { code?: string; message: string } | null };
const fake = (t: Record<string, Res>) => ({
  from: (name: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) q[m] = () => q;
    q.limit = async () => t[name] ?? { data: [], error: null };
    return q;
  },
});

describe("loadDealPlaybook", () => {
  it("reads the deal's latest type and returns its playbook", async () => {
    const db = fake({
      deal_playbooks_current: { data: rows, error: null },
      remote_prospect_events: { data: [
        { id: 9, prospect_id: "d1", kind: "deal_type", value: { type: "renewal" }, created_at: "2026-12-02T00:00:00Z" },
        { id: 4, prospect_id: "d1", kind: "deal_type", value: { type: "upsell" }, created_at: "2026-12-01T00:00:00Z" },
      ], error: null },
    });
    const pb = await loadDealPlaybook(db as never, "d1");
    expect(pb?.id).toBe(2);
  });
  it("a failed read throws with its code — never no playbook", async () => {
    const db = fake({ deal_playbooks_current: { data: null, error: { code: "42P01", message: "missing" } } });
    await expect(loadPlaybookSet(db as never)).rejects.toBeInstanceOf(PlaybookReadError);
    await expect(loadDealPlaybook(db as never, "d1")).rejects.toMatchObject({ code: "42P01" });
    const ev = fake({ remote_prospect_events: { data: null, error: { code: "XX000", message: "boom" } } });
    await expect(loadDealPlaybook(ev as never, "d1")).rejects.toMatchObject({ code: "XX000" });
  });
});
