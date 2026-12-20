import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";

/**
 * 0555 (review 2026-12-20): the Today screens (the Team view, a rep's steps) read only the flows still running, so they no
 * longer read every enrolment ever made; a deal or contact page reads them all for its history. Until 0555 is applied the
 * view is missing and the table is read, as before.
 */
function db(tables: Record<string, unknown[]>, opts: { viewMissing?: boolean } = {}) {
  const read: string[] = [];
  const client = {
    from: (table: string) => {
      read.push(table);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () =>
        table === "engage_enrolments_open" && opts.viewMissing
          ? { data: null, error: { message: "Could not find the table 'public.engage_enrolments_open' in the schema cache" } }
          : { data: tables[table] ?? [], error: null };
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
  return { client, read };
}
const enrolment = (id: string) => ({ id, flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" });
const tables = (running: string[], all: string[]) => ({
  engage_enrolments_open: running.map(enrolment),
  engage_enrolments: all.map(enrolment),
  engage_flows: [{ id: "f1", name: "Intro", steps: [{ kind: "task", delay: { amount: 0, unit: "business_days" }, title: "Call" }] }],
  remote_prospects_current: [{ id: "d1", name: "Deal", account_id: null, rep_id: "rep" }],
  contacts_current: [{ id: "c1", name: "Dana", title: null, account_id: null, email: null, phone: null }],
  engage_activities: [],
  profiles: [{ id: "rep", full_name: "Rae", manager_id: null }],
});

describe("Engage Today reads the running flows (0555)", () => {
  it("the Team view and a rep's steps read the running view, never the whole table", async () => {
    for (const repId of [undefined, "rep"]) {
      const { client, read } = db(tables(["e-live"], ["e-old", "e-live"]));
      const items = await listEngage(client, { repId });
      expect(items.map((i) => i.enrolmentId)).toEqual(["e-live"]);
      expect(read).toContain("engage_enrolments_open");
      expect(read).not.toContain("engage_enrolments");
    }
  });
  it("a deal or contact page reads every enrolment, ended ones included", async () => {
    for (const o of [{ prospectId: "d1" }, { contactId: "c1" }]) {
      const { client, read } = db(tables(["e-live"], ["e-old", "e-live"]));
      expect((await listEngage(client, o)).map((i) => i.enrolmentId)).toEqual(["e-old", "e-live"]);
      expect(read).not.toContain("engage_enrolments_open");
    }
  });
  it("until 0555 is applied the view is missing and the table is read, as before", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client, read } = db(tables([], ["e-old", "e-live"]), { viewMissing: true });
    expect((await listEngage(client)).map((i) => i.enrolmentId)).toEqual(["e-old", "e-live"]);
    expect(read).toContain("engage_enrolments");
    expect(err).toHaveBeenCalledWith(expect.stringMatching(/0555 not applied/));
    err.mockRestore();
  });
});
