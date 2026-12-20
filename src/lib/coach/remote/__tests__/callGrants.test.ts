import { describe, it, expect } from "vitest";
import { activeGrant, grantsForCall } from "../callGrants";

function db(grants: unknown[], revoked: string[], filters: Array<[string, string, unknown]> = []) {
  return {
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      let ids: string[] | null = null;
      for (const m of ["select", "order"]) q[m] = () => q;
      q.in = (_c: string, v: string[]) => ((ids = v), q);
      q.eq = (k: string, v: unknown) => (filters.push([t, k, v]), q);
      // Paged (review 2026-12-20): a page window over the rows; revocations only for the asked ids.
      const all = () => (t === "call_access_grants" ? grants : revoked.filter((g) => !ids || ids.includes(g)).map((g) => ({ grant_id: g })));
      q.range = async (f: number, to: number) => ({ data: all().slice(f, to + 1), error: null });
      return q;
    },
  } as never;
}
const G = (id: string, grantee: string) => ({ id, session_id: "s1", grantee_id: grantee, granted_by: "adm", reason: "training", created_at: "2026-11-25T00:00:00Z" });

describe("callGrants (0336)", () => {
  it("a grant is active until revoked; the viewer must be the grantee", async () => {
    expect(await activeGrant(db([G("g1", "u1")], []), "co1", "s1", "u1")).toMatchObject({ id: "g1", active: true });
    expect(await activeGrant(db([G("g1", "u1")], ["g1"]), "co1", "s1", "u1")).toBeNull();
    expect(await activeGrant(db([G("g1", "u1")], []), "co1", "s1", "someone-else")).toBeNull();
  });
  it("reads are pinned to the company", async () => {
    const filters: Array<[string, string, unknown]> = [];
    await grantsForCall(db([G("g1", "u1")], [], filters), "co1", "s1");
    expect(filters).toContainEqual(["call_access_grants", "company_id", "co1"]);
    expect(filters).toContainEqual(["call_access_revocations", "company_id", "co1"]);
  });
  it("a grant past the first 1000 rows is still found, and its revocation too (review 2026-12-20)", async () => {
    const old = Array.from({ length: 1000 }, (_, i) => G(`r${i}`, "u1"));
    const revokedAll = old.map((g) => g.id);
    expect(await activeGrant(db([...old, G("g-new", "u1")], revokedAll), "co1", "s1", "u1")).toMatchObject({ id: "g-new", active: true });
    expect(await activeGrant(db([...old, G("g-new", "u1")], [...revokedAll, "g-new"]), "co1", "s1", "u1")).toBeNull();
  });
});
