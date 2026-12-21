import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-21: the detail page's status change wrote the table directly, so a Blocked with no reason, a move
 * the graph forbids, and a move from a status someone else had already changed all went through.
 */
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(), supabaseEnabled: true }));
vi.mock("@/lib/team/profileNames", () => ({ profileNames: vi.fn() }));

import { createClient } from "@/lib/supabase/client";
import { changeTaskStatus } from "../tasks";

let updates: Array<Record<string, unknown>> = [];
let filters: Array<[string, unknown]> = [];

function fakeClient(rows: Array<{ id: string }>) {
  const chain: Record<string, unknown> = {};
  chain.update = (p: Record<string, unknown>) => { updates.push(p); return chain; };
  chain.eq = (c: string, v: unknown) => { filters.push([c, v]); return chain; };
  chain.select = () => chain;
  chain.maybeSingle = async () => ({ data: { company_id: "co1" }, error: null });
  chain.insert = async () => ({ error: null });
  chain.rpc = async () => ({ error: null });
  // The update's select resolves to the touched rows.
  chain.then = (res: (v: unknown) => unknown) => res({ data: rows, error: null });
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => chain,
    rpc: async () => ({ error: null }),
  };
}
const use = (rows: Array<{ id: string }>) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(fakeClient(rows));

beforeEach(() => { vi.clearAllMocks(); updates = []; filters = []; });

describe("changeTaskStatus", () => {
  it("refuses Blocked without a reason, and saves the reason with it", async () => {
    use([{ id: "t1" }]);
    await expect(changeTaskStatus({ taskId: "t1", fromStatus: "In Progress", toStatus: "Blocked" })).rejects.toThrow(/blocking/);
    expect(updates).toHaveLength(0);
    await changeTaskStatus({ taskId: "t1", fromStatus: "In Progress", toStatus: "Blocked", blockerReason: " waiting on legal " });
    expect(updates[0]).toEqual({ status: "Blocked", blocker_reason: "waiting on legal" });
  });

  it("refuses a move the graph forbids (a Completed task is not reopened)", async () => {
    use([{ id: "t1" }]);
    await expect(changeTaskStatus({ taskId: "t1", fromStatus: "Completed", toStatus: "In Progress" })).rejects.toThrow(/can't move/);
    expect(updates).toHaveLength(0);
  });

  it("writes only from the status the page showed, and says so when someone moved it meanwhile", async () => {
    use([]);
    await expect(changeTaskStatus({ taskId: "t1", fromStatus: "To Do", toStatus: "In Progress" })).rejects.toThrow(/changed since you opened it/);
    expect(filters).toContainEqual(["status", "To Do"]);
  });
});
