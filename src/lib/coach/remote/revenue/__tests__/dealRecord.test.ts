import { describe, it, expect } from "vitest";
import { accountRecordEmpty, accountRecordText, dealRecordText, loadAccountRecord, loadDealRecord } from "../dealRecord";
import { contactsText, researchBasis } from "../researchReport";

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
  // Review round 44: the research basis hashes this text, so the to-dos' read order must not change it.
  it("the same to-dos in a different order give the same text and the same research basis", () => {
    const todos = [
      { title: "Send pricing", status: "Completed", due_date: "2026-12-05" },
      { title: "Book demo", status: "To Do", due_date: null },
      { title: "Call CFO", status: "To Do", due_date: "2026-12-01" },
      { title: "Agenda", status: "To Do", due_date: null },
    ];
    const one = dealRecordText({ now, events: [], activities: [], todos, notes: [] });
    const two = dealRecordText({ now, events: [], activities: [], todos: [todos[3]!, todos[1]!, todos[0]!, todos[2]!], notes: [] });
    expect(two).toBe(one);
    const calls = [{ sessionId: "s1", version: 2 }];
    expect(researchBasis(calls, two)).toBe(researchBasis(calls, one));
    // Due first by date, then the ones with no date, by title.
    expect(one.indexOf("- Call CFO")).toBeLessThan(one.indexOf("- Send pricing"));
    expect(one.indexOf("- Send pricing")).toBeLessThan(one.indexOf("- Agenda"));
    expect(one.indexOf("- Agenda")).toBeLessThan(one.indexOf("- Book demo"));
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
  remote_prospect_events_now: { data: [], error: null },
  deal_activities: { data: [], error: null },
  remote_prospect_tasks: { data: [{ task_id: "t1" }], error: null },
  tasks: { data: [{ title: "Send pricing", status: "To Do", due_date: null }], error: null },
  deal_playbooks_current: { data: [{ id: 7, key: "meddic", name: "MEDDIC", deal_type: null, elements: [{ letter: "E", name: "Economic buyer", question: "?" }, { letter: "C", name: "Champion", question: "?" }] }], error: null },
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
  // Review round 44: the to-dos are read in a fixed order, so the read itself does not move them around.
  it("reads the to-dos ordered by id", async () => {
    const orders: unknown[][] = [];
    const inner = fakeDb(base());
    const db = { from: (t: string) => {
      const q = inner.from(t) as Record<string, unknown>;
      if (t === "tasks") q.order = (...a: unknown[]) => (orders.push(a), q);
      return q;
    } };
    await loadDealRecord(db as never, "p1");
    expect(orders).toEqual([["id"]]);
  });
  it("refused: a deal the caller can't see is hidden; any failed read is failed, never a partial record", async () => {
    expect(await loadDealRecord(fakeDb({ ...base(), remote_prospects_current: { data: null, error: null } }) as never, "p1")).toBe("hidden");
    for (const t of ["remote_prospects_current", "remote_prospect_events_now", "deal_activities", "remote_prospect_tasks", "tasks", "deal_playbooks_current", "remote_prospect_events", "deal_element_notes"]) {
      expect(await loadDealRecord(fakeDb({ ...base(), [t]: { data: null, error: { code: "XX000", message: "boom" } } }) as never, "p1"), t).toBe("failed");
    }
  });
  it("no playbook chosen (or the table not there) is no notes, not a failure", async () => {
    const r1 = await loadDealRecord(fakeDb({ ...base(), deal_playbooks_current: { data: [], error: null } }) as never, "p1");
    expect((r1 as { text: string }).text).toContain("Playbook notes written by the team (a teammate's note, not the customer's words):\n- none");
    const r2 = await loadDealRecord(fakeDb({ ...base(), deal_playbooks_current: { data: null, error: { code: "42P01", message: "relation does not exist" } } }) as never, "p1");
    expect(r2).not.toBe("failed");
  });
  it("the whole change history is read: the latest 60 changes are given, said as such, and the oldest still says its from (review 2026-12-20)", async () => {
    const ev = Array.from({ length: 70 }, (_, i) => ({ id: 70 - i, kind: "amount", value: { amount: (70 - i) * 1000 }, actor_id: null, created_at: `2026-${String(1 + Math.floor((69 - i) / 28)).padStart(2, "0")}-${String(1 + ((69 - i) % 28)).padStart(2, "0")}T00:00:00Z` }));
    const r = await loadDealRecord(fakeDb({ ...base(), remote_prospect_events_now: { data: ev, error: null } }) as never, "p1");
    const text = (r as { text: string }).text;
    expect(text).toContain("Changes (newest first; the latest 60 of 70):");
    expect(text.match(/: Amount /g)?.length).toBe(60);
    expect(text).toContain("Amount changed from 10,000 to 11,000");
    expect(text).not.toContain("Amount set to 11,000");
  });
  it("more activity or to-dos than shown says the list is cut; exactly the limit does not", async () => {
    const act = (n: number) => Array.from({ length: n }, () => ({ kind: "meeting_held", occurred_at: "2026-12-01T00:00:00Z", source: "HubSpot" }));
    const links = (n: number) => Array.from({ length: n }, (_, i) => ({ task_id: `t${i}` }));
    const cut = (await loadDealRecord(fakeDb({ ...base(), deal_activities: { data: act(61), error: null }, remote_prospect_tasks: { data: links(51), error: null } }) as never, "p1")) as { text: string };
    expect(cut.text).toContain("; the latest 60, older ones not listed:");
    expect(cut.text.match(/Meeting held/g)?.length).toBe(60);
    expect(cut.text).toContain("To-dos (the latest 50; older ones not listed):");
    const whole = (await loadDealRecord(fakeDb({ ...base(), deal_activities: { data: act(60), error: null }, remote_prospect_tasks: { data: links(50), error: null } }) as never, "p1")) as { text: string };
    expect(whole.text).not.toContain("older ones not listed");
  });
  it("the whole note history is read, past the first 1,000 rows (the newest note wins)", async () => {
    const old = Array.from({ length: 1000 }, () => ({ element: 0, action: "write", note: "old note", ai: null, actor_id: "u1", created_at: "2026-11-01T00:00:00Z" }));
    const rows = [...old, { element: 0, action: "write", note: "newest note", ai: null, actor_id: "u1", created_at: "2026-12-05T00:00:00Z" }];
    const r = await loadDealRecord(fakeDb({ ...base(), deal_element_notes: { data: rows, error: null } }) as never, "p1");
    expect((r as { text: string }).text).toContain("- Economic buyer: newest note");
  });
});

describe("loadDealRecord — AI fields (0470)", () => {
  const withFields = (): Record<string, Res> => ({
    ...base(),
    deal_ai_fields_current: { data: { fields: [{ id: "budget", name: "Budget", question: "?", type: "yes_no" }, { id: "pain", name: "Pain", question: "?", type: "text" }] }, error: null },
    deal_ai_field_values: {
      data: [
        { field_id: "budget", field_type: "yes_no", action: "write", value: { yes: true }, actor_id: "u1", created_at: "x" },
        { field_id: "budget", field_type: "yes_no", action: "validate", value: null, actor_id: "u1", created_at: "x" },
        { field_id: "pain", field_type: "text", action: "ai_suggest", value: { text: "Orders get lost" }, actor_id: "u1", created_at: "x" },
      ],
      error: null,
    },
  });
  it("allowed: a person's value is given, the AI's own answer is not", async () => {
    const text = ((await loadDealRecord(fakeDb(withFields()) as never, "p1")) as { text: string }).text;
    expect(text).toContain("- Budget (validated): Yes");
    expect(text).not.toContain("Orders get lost");
  });
  it("refused: a failed read is failed; no list (or no table) leaves the section out", async () => {
    for (const t of ["deal_ai_fields_current", "deal_ai_field_values"]) {
      expect(await loadDealRecord(fakeDb({ ...withFields(), [t]: { data: null, error: { code: "XX000", message: "boom" } } }) as never, "p1"), t).toBe("failed");
    }
    const r = await loadDealRecord(fakeDb({ ...withFields(), deal_ai_fields_current: { data: null, error: { code: "42P01" } } }) as never, "p1");
    expect((r as { text: string }).text).not.toContain("AI fields");
  });
});

describe("accountRecordText (R25b)", () => {
  const deals = [
    { id: "d1", name: "Denver backup", status: "open", stage_label: "Proposal", amount: 18000, close_date: "2027-01-20", next_call_date: null },
    { id: "d2", name: "", status: "won", stage_label: null, amount: null, close_date: null, next_call_date: null },
  ];
  it("allowed: each deal and where it stands; changes, activity and to-dos by deal and date; calls left to the transcripts", () => {
    const t = accountRecordText({
      account: { name: "Acme" },
      deals,
      timeline: [
        { kind: "call", at: "2026-12-05T00:00:00Z", sessionId: "s1", label: null, channel: null, dealId: "d1", contactIds: [] },
        { kind: "deal", at: "2026-12-02T10:00:00Z", dealId: "d1", what: "close_date", value: { date: "2027-01-20" } },
        { kind: "activity", at: "2026-11-29T09:00:00Z", dealId: "d1", what: "email_sent", source: "HubSpot" },
        { kind: "task", at: "2026-11-28T09:00:00Z", dealId: "d2", taskId: "t1", title: "Send contract", done: true },
      ],
    });
    expect(t).toContain("Account: Acme. 2 deals you can see.");
    expect(t).toContain("- Denver backup: stage Proposal (open); amount 18,000; close date 2027-01-20; next call not booked");
    expect(t).toContain("- Unnamed deal: stage Won; amount not set");
    expect(t).toContain("- 2026-12-02: Denver backup: close date set to 2027-01-20");
    expect(t).toContain("- 2026-11-29: Denver backup: Email sent to the customer (logged by HubSpot)");
    expect(t).toContain('- 2026-11-28: Unnamed deal: to-do "Send contract" (closed)');
    expect(t).not.toContain("2026-12-05");
  });
  it("past 50 deals the rest are counted, not dropped silently; nothing logged says none", () => {
    const many = Array.from({ length: 53 }, (_, i) => ({ id: `d${i}`, name: `Deal ${i}`, status: "open", stage_label: null, amount: null, close_date: null, next_call_date: null }));
    const t = accountRecordText({ account: { name: "Acme" }, deals: many, timeline: [] });
    expect(t).toContain("- (3 older deals not listed)");
    expect(t).not.toContain("Deal 50:");
    expect(t).toContain("newest first:\n- none");
  });
  // Review round 44: the research report's record names nothing that depends on who reads it.
  it("neutral: two readers who see different numbers of deals but the same newest ones get the same text and basis", () => {
    const deal = (i: number) => ({ id: `d${i}`, name: `Deal ${i}`, status: "open", stage_label: null, amount: null, close_date: null, next_call_date: null });
    const seesMore = Array.from({ length: 58 }, (_, i) => deal(i));
    const seesFewer = seesMore.slice(0, 53);
    const timeline = [{ kind: "deal" as const, at: "2026-12-02T10:00:00Z", dealId: "d1", what: "close_date", value: { date: "2027-01-20" } }];
    const contacts = contactsText([{ name: "Pat Lee", title: "CFO" }], 1);
    const a = `${accountRecordText({ account: { name: "Acme" }, deals: seesMore, timeline }, { neutral: true })}\n\n${contacts}`;
    const b = `${accountRecordText({ account: { name: "Acme" }, deals: seesFewer, timeline }, { neutral: true })}\n\n${contacts}`;
    expect(a).toBe(b);
    const calls = [{ sessionId: "s1", version: 1 }];
    expect(researchBasis(calls, a)).toBe(researchBasis(calls, b));
    expect(a).not.toMatch(/you can see|older deals not listed/);
    expect(a).toContain("Account: Acme.\n\nDeals (newest first; at most 50 listed):");
    // Ask keeps the reader's own count.
    expect(accountRecordText({ account: { name: "Acme" }, deals: seesFewer, timeline })).toContain("Account: Acme. 53 deals you can see.");
  });
  it("calls don't use up the 80-item record window (they are in the transcripts already)", () => {
    const callItems = Array.from({ length: 90 }, (_, i) => ({ kind: "call" as const, at: `2026-12-05T00:${String(i % 60).padStart(2, "0")}:00Z`, sessionId: `s${i}`, label: null, channel: null, dealId: "d1", contactIds: [] }));
    const t = accountRecordText({ account: { name: "Acme" }, deals, timeline: [...callItems, { kind: "deal", at: "2026-11-01T00:00:00Z", dealId: "d1", what: "stage", value: { status: "open", label: "Proposal" } }] });
    expect(t).toContain("- 2026-11-01: Denver backup: stage set to Proposal (open)");
  });
});

describe("accountRecordEmpty (review round 50)", () => {
  it("empty only with no deal and nothing but calls on the timeline", () => {
    expect(accountRecordEmpty({ deals: [], timeline: [] })).toBe(true);
    expect(accountRecordEmpty({ deals: [], timeline: [{ kind: "call" }] })).toBe(true);
    expect(accountRecordEmpty({ deals: [{ id: "d1" }], timeline: [] })).toBe(false);
    expect(accountRecordEmpty({ deals: [], timeline: [{ kind: "activity" }] })).toBe(false);
  });
});

describe("loadAccountRecord (R25b)", () => {
  const db = (acc: Res) => ({ from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "is"]) q[m] = () => q;
    q.maybeSingle = async () => (t === "accounts_current" ? acc : { data: null, error: null });
    q.then = (ok: (v: Res) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    q.range = async () => ({ data: [], error: null });
    return q;
  } });
  it("allowed: the account the caller can see gives its record", async () => {
    const r = await loadAccountRecord(db({ data: { id: "a1", name: "Acme", created_at: "2026-11-01T00:00:00Z" }, error: null }) as never, "a1");
    expect((r as { text: string }).text).toContain("Account: Acme. 0 deals you can see.");
    // No deal and nothing logged: empty, so Ask with no calls runs no AI (review round 50).
    expect((r as { empty: boolean }).empty).toBe(true);
  });
  it("refused: an account the caller can't see is hidden; a failed read is failed", async () => {
    expect(await loadAccountRecord(db({ data: null, error: null }) as never, "a1")).toBe("hidden");
    expect(await loadAccountRecord(db({ data: null, error: { message: "boom" } }) as never, "a1")).toBe("failed");
  });
});
