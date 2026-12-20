import { describe, it, expect } from "vitest";
import { contactsOfDeal } from "../accounts";

/** Review 2026-12-20: a deal's contacts are every one of them, not the first 200 by id. */
const N = 250;
const ids = Array.from({ length: N }, (_, i) => `c${String(i).padStart(3, "0")}`);
const db = {
  from: (table: string) => {
    let lim = Infinity;
    let inIds: string[] | null = null;
    const rows = () =>
      table === "deal_contacts_current"
        ? ids.map((id) => ({ contact_id: id, role: "user" }))
        : ids.filter((id) => !inIds || inIds.includes(id)).map((id) => ({ id, name: `Person ${id}`, title: null, account_id: null, email: null, phone: null }));
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "order"]) q[m] = () => q;
    q.in = (_c: string, v: string[]) => ((inIds = v), q);
    q.limit = (n: number) => ((lim = n), q);
    q.range = async (f: number, t: number) => ({ data: rows().slice(f, t + 1), error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: rows().slice(0, lim), error: null });
    return q;
  },
} as never;

describe("contactsOfDeal", () => {
  it("reads every contact on a deal past 200", async () => {
    const got = await contactsOfDeal(db, "d1");
    expect(got).toHaveLength(N);
    expect(got.every((c) => c.role === "user")).toBe(true);
  });
});
