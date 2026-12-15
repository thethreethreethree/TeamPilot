import { describe, it, expect } from "vitest";
import { companyPeople } from "../teamScope";

// companyPeople read the company in one request, which stops at 1000 rows: a larger company lost people from every
// team picker (2026-12-16). It now pages to the end.
describe("companyPeople — a company of more than 1000 people", () => {
  it("reads every page, not the first thousand", async () => {
    const all = Array.from({ length: 1005 }, (_, i) => ({ id: `p${String(i).padStart(4, "0")}`, company_id: "co1", manager_id: null, role: "Member", sales_coach_role: null }));
    const admin = {
      from: () => {
        let lo = 0;
        let hi = 0;
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "order"]) q[m] = () => q;
        q.range = (f: number, t: number) => ((lo = f), (hi = t), q);
        q.then = (ok: (v: unknown) => unknown) => ok({ data: all.slice(lo, hi + 1), error: null });
        return q;
      },
    };
    const people = await companyPeople(admin as never, "co1");
    expect(people).toHaveLength(1005);
    expect(people.at(-1)?.id).toBe("p1004");
  });
});
