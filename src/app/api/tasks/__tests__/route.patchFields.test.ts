import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-21: PATCH saved its fields as sent (a "Banana" priority, a null title) and accepted any profile id as
 * the assignee; the board's name-only edit left the old person's id on the task.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));

import { createClient } from "@/lib/supabase/server";
import { PATCH } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

let written: Record<string, unknown> | null = null;

/** profileRows: what a profiles read returns (the assignee check or the name lookup). */
function fakeSb(profileRows: Array<{ id: string; full_name: string; status: string; company_id?: string }>) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => {
      if (table === "profiles") {
        const f: Array<[string, unknown]> = [];
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = (c: string, v: unknown) => { f.push([c, v]); return q; };
        q.ilike = () => q;
        q.neq = () => q;
        q.order = () => q;
        q.limit = async () => ({ data: profileRows, error: null });
        q.maybeSingle = async () => {
          if (f.some(([c]) => c === "id") && f.some(([c, v]) => c === "id" && v === "u1")) return { data: { company_id: "co-1" }, error: null };
          const want = f.find(([c]) => c === "id")?.[1];
          return { data: profileRows.find((r) => r.id === want) ?? null, error: null };
        };
        return q;
      }
      if (table === "tasks") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "To Do", blocker_reason: null }, error: null }) }) }),
          update: (p: Record<string, unknown>) => {
            written = p;
            const q = { eq: () => q, select: async () => ({ data: [{ id: ID }], error: null }) };
            return q;
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}
const use = (rows: Parameters<typeof fakeSb>[0]) => (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(fakeSb(rows));
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof PATCH>[0];

beforeEach(() => { vi.clearAllMocks(); written = null; });

describe("PATCH /api/tasks field checks", () => {
  it("refuses a priority outside the list and a null title, without writing", async () => {
    use([]);
    expect((await PATCH(req({ id: ID, priority: "Banana" }))).status).toBe(400);
    expect((await PATCH(req({ id: ID, title: null }))).status).toBe(400);
    expect(written).toBeNull();
  });

  it("refuses an assignee who is not an active teammate", async () => {
    use([]); // not found in this company
    expect((await PATCH(req({ id: ID, assigneeUserId: BOB }))).status).toBe(400);
    use([{ id: BOB, full_name: "Bob", status: "removed" }]);
    expect((await PATCH(req({ id: ID, assigneeUserId: BOB }))).status).toBe(400);
    expect(written).toBeNull();
  });

  it("an active teammate as assignee also sets the name", async () => {
    use([{ id: BOB, full_name: "Bob Reyes", status: "active" }]);
    expect((await PATCH(req({ id: ID, assigneeUserId: BOB }))).status).toBe(200);
    expect(written).toMatchObject({ assignee_user_id: BOB, assignee: "Bob Reyes" });
  });

  it("a name-only reassignment keeps the id in step: the one teammate with that name, else none", async () => {
    use([{ id: BOB, full_name: "Bob Reyes", status: "active" }]);
    await PATCH(req({ id: ID, assignee: "Bob Reyes" }));
    expect(written).toMatchObject({ assignee: "Bob Reyes", assignee_user_id: BOB });
    use([{ id: BOB, full_name: "Bob", status: "active" }, { id: ID, full_name: "Bob", status: "active" }]);
    await PATCH(req({ id: ID, assignee: "Bob" }));
    expect(written).toMatchObject({ assignee: "Bob", assignee_user_id: null });
  });
});
