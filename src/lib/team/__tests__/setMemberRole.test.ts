import { describe, it, expect } from "vitest";
import { setMemberRole } from "../setMemberRole";

/** The one place the role rules live (2026-11-25): company pin and never the last admin. */
function db(target: Record<string, unknown> | null, admins: number, changedRows: unknown[] = [{ id: "u" }], updateErr: unknown = null) {
  const updates: unknown[] = [];
  return {
    updates,
    sb: {
      from: () => {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in"]) b[m] = () => b;
        b.maybeSingle = async () => ({ data: target, error: null });
        b.then = (res: (v: unknown) => unknown) => res({ count: admins, error: null });
        b.update = (row: unknown) => {
          updates.push(row);
          const u: Record<string, unknown> = {};
          u.eq = () => u;
          u.select = () => u;
          u.then = (res: (v: unknown) => unknown) => res({ data: updateErr ? null : changedRows, error: updateErr });
          return u;
        };
        return b;
      },
    } as never,
  };
}

describe("setMemberRole", () => {
  it("another company's member is not found, nothing written", async () => {
    const d = db({ id: "u", role: "Member", company_id: "other" }, 2);
    expect(await setMemberRole(d.sb, "co1", "u", "Manager")).toMatchObject({ ok: false, status: 404 });
    expect(d.updates).toEqual([]);
  });
  it("never demotes the last admin", async () => {
    const d = db({ id: "u", role: "CEO", company_id: "co1", status: "active" }, 1);
    expect(await setMemberRole(d.sb, "co1", "u", "Manager")).toMatchObject({ ok: false, status: 409 });
    expect(d.updates).toEqual([]);
  });
  it("otherwise sets the role and says what it was", async () => {
    const d = db({ id: "u", role: "Member", company_id: "co1", status: "active" }, 1);
    expect(await setMemberRole(d.sb, "co1", "u", "Manager")).toEqual({ ok: true, from: "Member" });
    expect(d.updates).toEqual([{ role: "Manager" }]);
  });
  it("a removed member's role is not changed (review 2026-12-14)", async () => {
    const d = db({ id: "u", role: "Member", company_id: "co1", status: "removed" }, 2);
    expect(await setMemberRole(d.sb, "co1", "u", "CEO")).toMatchObject({ ok: false, status: 409 });
    expect(d.updates).toEqual([]);
  });
  it("refuses a role the Team page can't set (the CSV once could set 'Lead')", async () => {
    const d = db({ id: "u", role: "Member", company_id: "co1", status: "active" }, 2);
    expect(await setMemberRole(d.sb, "co1", "u", "Lead")).toMatchObject({ ok: false, status: 400 });
    expect(d.updates).toEqual([]);
  });
  it("a member removed between the read and the write: 409, not ok (review 2026-12-14)", async () => {
    const d = db({ id: "u", role: "Member", company_id: "co1", status: "active" }, 2, []);
    expect(await setMemberRole(d.sb, "co1", "u", "Manager")).toMatchObject({ ok: false, status: 409 });
  });
  it("the database refusing the last admin (0533, P0410) is a 409 with the reason, not a 500", async () => {
    const d = db({ id: "u", role: "CEO", company_id: "co1", status: "active" }, 2, [], { code: "P0410", message: "keep an admin" });
    expect(await setMemberRole(d.sb, "co1", "u", "Manager")).toMatchObject({ ok: false, status: 409 });
  });
});
