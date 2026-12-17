import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { abandonEmptyDraft } from "../abandonDraft";

function fakeSb(result: { data: unknown; error: { message: string } | null }) {
  const calls: Array<[string, unknown]> = [];
  const chain = {
    delete: () => chain,
    eq: (c: string, v: unknown) => { calls.push([c, v]); return chain; },
    select: () => Promise.resolve(result),
  };
  const sb = { from: vi.fn(() => chain) } as unknown as SupabaseClient;
  return { sb, calls };
}

const lineError = { code: "23503", message: "insert violates foreign key fin_bill_lines_account_id_fkey" };

describe("abandonEmptyDraft", () => {
  it("removes only that draft and says the document was not created, with the plain reason", async () => {
    const { sb, calls } = fakeSb({ data: [{ id: "b1" }], error: null });
    const res = await abandonEmptyDraft(sb, { table: "fin_bills", id: "b1", noun: "bill", label: "ap/bills", lineError });
    expect(res.status).toBe(400);
    const j = await res.json();
    expect(j.error).toMatch(/lines couldn't be saved, so it was not created/);
    expect(j.error).toMatch(/no longer exists/);
    expect(j.error).not.toMatch(/fkey/);
    expect(j.id).toBeUndefined();
    expect(calls).toEqual([["id", "b1"], ["status", "draft"]]);
  });

  it("when the draft can't be removed it says so and returns the id", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const result of [{ data: [], error: null }, { data: null, error: { message: "denied" } }]) {
      const { sb } = fakeSb(result);
      const res = await abandonEmptyDraft(sb, { table: "fin_bills", id: "b1", noun: "bill", label: "ap/bills", lineError });
      const j = await res.json();
      expect(j.error).toMatch(/empty draft couldn't be removed/);
      expect(j.id).toBe("b1");
    }
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});
