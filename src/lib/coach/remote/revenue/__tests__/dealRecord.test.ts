import { describe, it, expect } from "vitest";
import { dealRecordText, loadDealRecord } from "../dealRecord";

/**
 * R25a: the deal's record for Ask — where it stands, its changes, logged activity (no words), to-dos, and the team's
 * own playbook notes (never the AI's earlier reads). A deal the asker can't see is "hidden"; any failed read is
 * "failed", never a partial record.
 */
const now = { name: "Acme", status: "open", stage_label: "Proposal", amount: 25000, close_date: "2027-01-15", next_call_date: null };

describe("dealRecordText", () => {
  it("allowed: dated lines for each part; a change says from and to; a to-do shows its status", () => {
    const t = dealRecordText({
      now,
      events: [
        { kind: "close_date", value: { date: "2027-01-15" }, actor_id: null, created_at: "2026-12-03T10:00:00Z" },
        { kind: "close_date", value: { date: "2026-12-20" }, actor_id: null, created_at: "2026-11-20T10:00:00Z" },
      ],
      activities: [{ kind: "email_received", occurred_at: "2026-12-04T09:00:00Z", source: "HubSpot" }],
      todos: [{ title: "Send pricing", status: "Completed", due_date: "2026-12-05" }, { title: "Book demo", status: "To Do", due_date: null }],
      notes: [{ element: "Economic buyer", note: "CFO signs over 20k", validated: true }],
    });
    expect(t).toContain("Now: stage Proposal (open); amount 25,000; close date 2027-01-15; next call not booked.");
    expect(t).toContain("- 2026-12-03: Close date changed from 2026-12-20 to 2027-01-15");
    expect(t).toContain("- 2026-11-20: Close date set to 2026-12-20");
    expect(t).toContain("- 2026-12-04: Email received from the customer (logged by HubSpot)");
    expect(t).toContain("- Send pricing (Completed, due 2026-12-05)");
    expect(t).toContain("- Book demo (To Do)");
    expect(t).toContain("- Economic buyer (validated): CFO signs over 20k");
  });
  it("an empty part says none, so the coach can't read silence as missing data", () => {
    const t = dealRecordText({ now: { ...now, amount: null }, events: [], activities: [], todos: [], notes: [] });
    expect(t).toContain("amount not set");
    expect(t.match(/- none/g)?.length).toBe(4);
  });
});

type Res = { data: unknown; error: unknown };
function fakeDb(tables: Record<string, Res>) {
  const seen: string[] = [];
  return {
    seen,
    from: (t: string) => {
      seen.push(t);
      const r = tables[t] ?? { data: [], error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in", "is"]) q[m] = () => q;
      q.range = async (f: number, to: number) => (Array.isArray(r.data) ? { data: (r.data as unknown[]).slice(f, to + 1), error: r.error } : f > 0 ? { data: [], error: r.error } : r);
      q.maybeSingle = async () => r;
      q.then = (ok: (v: Res) => unknown, no: (e: unknown) => unknown) => Promise.resolve(r).then(ok, no);
      return q;
    },
  };
}
const base = (): Record<string, Res> => ({
  remote_prospects_current: { data: now, error: null },
  remote_prospect_events: { data: [], error: null },
  deal_activities: { data: [], error: null },
  remote_prospect_tasks: { data: [{ task_id: "t1" }], error: null },
  tasks: { data: [{ title: "Send pricing", status: "To Do", due_date: null }], error: null },
  deal_playbook_current: { data: { id: 7, elements: [{ letter: "E", name: "Economic buyer", question: "?" }, { letter: "C", name: "Champion", question: "?" }] }, error: null },
  deal_element_notes: {
    data: [
      { element: 0, action: "write", note: "CFO signs", ai: null, actor_id: "u1", created_at: "2026-12-01T00:00:00Z" },
      { element: 1, action: "ai_suggest", note: null, ai: { answer: "Dana seems keen", cites: [] }, actor_id: "u1", created_at: "2026-12-01T00:00:00Z" },
    ],
    error: null,
  },
});

describe("loadDealRecord", () => {
  it("allowed: reads every part as the caller; a person's note is given, the AI's own read is not", async () => {
    const r = await loadDealRecord(fakeDb(base()) as never, "p1");
    expect(r).not.toBe("failed");
    const text = (r as { text: string }).text;
    expect(text).toContain("- Send pricing (To Do)");
    expect(text).toContain("- Economic buyer: CFO signs");
    expect(text).not.toContain("Dana seems keen");
  });
  it("refused: a deal the caller can't see is hidden; any failed read is failed, never a partial record", async () => {
    expect(await loadDealRecord(fakeDb({ ...base(), remote_prospects_current: { data: null, error: null } }) as never, "p1")).toBe("hidden");
    for (const t of ["remote_prospects_current", "remote_prospect_events", "deal_activities", "remote_prospect_tasks", "tasks", "deal_playbook_current", "deal_element_notes"]) {
      expect(await loadDealRecord(fakeDb({ ...base(), [t]: { data: null, error: { code: "XX000", message: "boom" } } }) as never, "p1"), t).toBe("failed");
    }
  });
  it("no playbook chosen (or the table not there) is no notes, not a failure", async () => {
    const r1 = await loadDealRecord(fakeDb({ ...base(), deal_playbook_current: { data: null, error: null } }) as never, "p1");
    expect((r1 as { text: string }).text).toContain("Playbook notes written by the team (a teammate's note, not the customer's words):\n- none");
    const r2 = await loadDealRecord(fakeDb({ ...base(), deal_playbook_current: { data: null, error: { code: "42P01" } } }) as never, "p1");
    expect(r2).not.toBe("failed");
  });
  it("the whole note history is read, past the first 1,000 rows (the newest note wins)", async () => {
    const old = Array.from({ length: 1000 }, () => ({ element: 0, action: "write", note: "old note", ai: null, actor_id: "u1", created_at: "2026-11-01T00:00:00Z" }));
    const rows = [...old, { element: 0, action: "write", note: "newest note", ai: null, actor_id: "u1", created_at: "2026-12-05T00:00:00Z" }];
    const r = await loadDealRecord(fakeDb({ ...base(), deal_element_notes: { data: rows, error: null } }) as never, "p1");
    expect((r as { text: string }).text).toContain("- Economic buyer: newest note");
  });
});
