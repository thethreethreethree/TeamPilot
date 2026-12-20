import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listEngage } from "../today";

/** 0489 (C-ENG-52): Today fills {my_booking_link} with the enrolment rep's newest link; a gap stays visible otherwise. */
function db(tables: Record<string, unknown[]>, failing: string[] = []) {
  return {
    from: (table: string) => {
      // 0555: the Today screens read the running enrolments; this fake holds them under the table name.
      table = table === "engage_enrolments_open" ? "engage_enrolments" : table;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "in"]) q[m] = () => q;
      const res = () => (failing.includes(table) ? { data: null, error: { message: "denied" } } : { data: tables[table] ?? [], error: null });
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  } as never;
}
const base = {
  engage_enrolments: [{ id: "e1", flow_id: "f1", prospect_id: "d1", contact_id: "c1", rep_id: "rep", created_at: "2026-12-01T10:00:00Z" }],
  engage_flows: [{ id: "f1", name: "Intro", steps: [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Time to talk?", body: "Pick a time: {my_booking_link}" }] }],
  remote_prospects_current: [{ id: "d1", name: "Acme deal", account_id: null }],
  contacts_current: [{ id: "c1", name: "Dana Smith", title: null, account_id: null, email: null, phone: null }],
  engage_activities: [],
  profiles: [{ id: "rep", full_name: "Rae Cole", manager_id: null }],
  engage_booking_links: [
    { id: 1, user_id: "rep", url: "https://cal.example.com/old" },
    { id: 2, user_id: "rep", url: "https://cal.example.com/rae" },
    { id: 3, user_id: "other", url: "https://cal.example.com/other" },
  ],
};

describe("Engage Today — booking link (C-ENG-52)", () => {
  it("allowed: the rep's newest link fills the step", async () => {
    const [item] = await listEngage(db(base));
    expect(item!.step!.text).toBe("Pick a time: https://cal.example.com/rae");
    expect(item!.vars.myBookingLink).toBe("https://cal.example.com/rae");
  });
  it("refused to guess: a cleared link, none set, or a failed read leaves the gap visible — the day still loads", async () => {
    const cleared = await listEngage(db({ ...base, engage_booking_links: [...base.engage_booking_links, { id: 4, user_id: "rep", url: null }] }));
    expect(cleared[0]!.step!.text).toBe("Pick a time: [my_booking_link]");
    const none = await listEngage(db({ ...base, engage_booking_links: [] }));
    expect(none[0]!.step!.text).toBe("Pick a time: [my_booking_link]");
    const failed = await listEngage(db(base, ["engage_booking_links"]));
    expect(failed[0]!.step!.text).toBe("Pick a time: [my_booking_link]");
  });
});
