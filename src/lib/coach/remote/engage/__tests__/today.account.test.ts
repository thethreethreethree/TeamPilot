import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";
import { groupByAccount } from "../priority";

/** C-ENG-10: each Today step carries its DEAL's account (not the contact's), for "By account". */
function db(tables: Record<string, unknown[]>) {
  return {
    from: (table: string) => {
      // 0555: the Today screens read the running enrolments; this fake holds them under the table name.
      table = table === "engage_enrolments_open" ? "engage_enrolments" : table;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () => ({ data: tables[table] ?? [], error: null });
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
}
const steps = [{ kind: "email", delay: { amount: 0, unit: "hours" }, title: "Hi", body: "" }];
const base = (dealAccount: string | null, accounts: unknown[]) => ({
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps }],
  remote_prospects_current: [{ id: "d1", name: "Acme deal", account_id: dealAccount, last_reply_at: null }],
  contacts_current: [{ id: "c1", name: "Dana", title: null, account_id: "a-contact", email: null, phone: null }],
  accounts_current: accounts,
  engage_activities: [],
  profiles: [],
});

describe("Engage Today — the step's account (C-ENG-10)", () => {
  it("is the deal's account with its name, never the contact's", async () => {
    const [item] = await listEngage(db(base("a-deal", [{ id: "a-deal", name: "Acme Inc" }, { id: "a-contact", name: "Other Co" }])));
    expect(item!.accountId).toBe("a-deal");
    expect(item!.accountName).toBe("Acme Inc");
  });
  it("a deal with no account has none; an account whose name can't be read keeps its id with no name", async () => {
    const [none] = await listEngage(db(base(null, [{ id: "a-contact", name: "Other Co" }])));
    expect([none!.accountId, none!.accountName]).toEqual([null, null]);
    const [hidden] = await listEngage(db(base("a-deal", [])));
    expect([hidden!.accountId, hidden!.accountName]).toEqual(["a-deal", null]);
  });
});

describe("groupByAccount", () => {
  const s = (id: string, accountId: string | null, dueAt: string | null, accountName: string | null = accountId) => ({ id, accountId, accountName, dueAt });
  it("groups by account, soonest-due account first, steps by due time, no-account last", () => {
    const g = groupByAccount([s("1", "b", "2026-12-03"), s("2", null, "2026-12-01"), s("3", "a", "2026-12-04"), s("4", "b", "2026-12-02"), s("5", "a", null)]);
    expect(g.map((x) => x.accountId)).toEqual(["b", "a", null]);
    expect(g[0]!.steps.map((x) => x.id)).toEqual(["4", "1"]);
    expect(g[1]!.steps.map((x) => x.id)).toEqual(["3", "5"]);
  });
  it("a step from an older server with no account field joins the no-account group", () => {
    expect(groupByAccount([{ dueAt: "2026-12-01" }, { accountId: "a", accountName: "A", dueAt: "2026-12-02" }]).map((x) => x.accountId)).toEqual(["a", null]);
  });
});
