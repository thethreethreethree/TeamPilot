import { describe, it, expect } from "vitest";
import { optedOutContacts } from "../optOut";

/**
 * The one "may we contact them" verdict (plan E2 + 0465, C-ENG-23). Pinned: a flow's opt-out counts; the contact's own
 * flag counts when its LATEST event is on; clearing the flag never clears a flow's opt-out; a failed read is "failed",
 * never "nobody opted out"; a full page reads on.
 */
const admin = (t: { flags?: unknown[]; ens?: unknown[]; acts?: unknown[]; fail?: string; pages?: Record<string, unknown[][]> }) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
    // Paged reads (review 2026-12-14): .range(from, to); `pages` serves a table page by page.
    q.range = async (from: number) => {
      if (t.fail === table) return { data: null, error: { message: "boom" } };
      if (t.pages?.[table]) return { data: t.pages[table][Math.floor(from / 1000)] ?? [], error: null };
      const rows = table === "contact_events" ? t.flags : table === "engage_enrolments" ? t.ens : t.acts;
      return { data: from === 0 ? rows ?? [] : [], error: null };
    };
    return q;
  },
}) as never;

describe("optedOutContacts", () => {
  it("the latest flag decides per contact; a flow's opt-out counts whatever the flag says", async () => {
    const out = await optedOutContacts(admin({
      // Newest first: k1 on now (was off); k2 off now (was on); k3 off but opted out in a flow.
      flags: [{ contact_id: "k1", value: { on: true } }, { contact_id: "k2", value: { on: false } }, { contact_id: "k1", value: { on: false } }, { contact_id: "k2", value: { on: true } }, { contact_id: "k3", value: { on: false } }],
      ens: [{ id: "e3", contact_id: "k3" }],
      acts: [{ enrolment_id: "e3" }],
    }), "co", ["k1", "k2", "k3", "k4"]);
    expect(out).toEqual(new Set(["k1", "k3"]));
  });
  it("a failed read of any source is 'failed'", async () => {
    for (const t of ["contact_events", "engage_enrolments", "engage_activities"]) {
      expect(await optedOutContacts(admin({ fail: t, ens: [{ id: "e", contact_id: "k" }] }), "co", ["k"])).toBe("failed");
    }
  });
  it("past 1000 enrolments it reads on instead of giving up, and finds an opt-out on the second page (review 2026-12-14)", async () => {
    const first = Array.from({ length: 1000 }, (_, i) => ({ id: `e${i}`, contact_id: "k1" }));
    const out = await optedOutContacts(
      admin({ flags: [], pages: { engage_enrolments: [first, [{ id: "e-late", contact_id: "k2" }]] }, acts: [{ enrolment_id: "e-late" }] }),
      "co",
      ["k1", "k2"],
    );
    expect(out).toEqual(new Set(["k2"]));
  });
  it("no contacts asked: nobody, without a read", async () => {
    expect(await optedOutContacts(admin({ fail: "contact_events" }), "co", [])).toEqual(new Set());
  });
});
