import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-14: toggleTaskStep / editTaskStepBody never checked the write, so the checklist rollback never ran;
 * deleteTaskStep read "no error" as deleted even when the delete matched no row (RLS, or completed meanwhile).
 */
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(), supabaseEnabled: true }));

import { createClient } from "@/lib/supabase/client";
import { toggleTaskStep, editTaskStepBody, deleteTaskStep } from "../tasks";

function fakeClient(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  for (const m of ["update", "delete", "eq", "is"]) chain[m] = () => chain;
  chain.select = () => Promise.resolve(result);
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => chain,
  };
}
const use = (r: { data: unknown; error: unknown }) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(fakeClient(r));

beforeEach(() => vi.clearAllMocks());

describe("task step writes fail loud", () => {
  it("toggleTaskStep resolves when a row was updated", async () => {
    use({ data: [{ id: "s1" }], error: null });
    await expect(toggleTaskStep({ stepId: "s1", completed: true })).resolves.toBeUndefined();
  });
  it("toggleTaskStep throws on a write error", async () => {
    use({ data: null, error: { message: "boom" } });
    await expect(toggleTaskStep({ stepId: "s1", completed: true })).rejects.toThrow(/Couldn't update the step/);
  });
  it("toggleTaskStep throws when no row matched", async () => {
    use({ data: [], error: null });
    await expect(toggleTaskStep({ stepId: "s1", completed: false })).rejects.toThrow(/not found or not permitted/);
  });
  it("editTaskStepBody resolves on success and throws when no row matched", async () => {
    use({ data: [{ id: "s1" }], error: null });
    await expect(editTaskStepBody({ stepId: "s1", body: "x" })).resolves.toBeUndefined();
    use({ data: [], error: null });
    await expect(editTaskStepBody({ stepId: "s1", body: "x" })).rejects.toThrow(/Couldn't save the step/);
  });
  it("deleteTaskStep is true only when a row was deleted", async () => {
    use({ data: [{ id: "s1" }], error: null });
    expect(await deleteTaskStep("s1")).toBe(true);
    use({ data: [], error: null });
    expect(await deleteTaskStep("s1")).toBe(false);
    use({ data: null, error: { message: "boom" } });
    expect(await deleteTaskStep("s1")).toBe(false);
  });
});
