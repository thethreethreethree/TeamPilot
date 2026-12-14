import { describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "../../data/__tests__/_supabaseMock";

/**
 * A failed CRM read is not "no customers" (review 2026-12-14). Supabase returns the failure; these functions turned it
 * into an empty list or a missing account. Now it throws (the admin route answers 500), while `.single()` matching no
 * row (PGRST116) is still "not found".
 */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { listAccounts, fetchAccount } from "../data";

describe("crm reads", () => {
  it("a failed account list read throws, never an empty list", async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient({ crm_account_summary: { data: null, error: { message: "db down" } } }, []) as never);
    await expect(listAccounts()).rejects.toThrow(/\[crm\] account search failed/);
  });
  it("a failed account read throws, never 'not found'", async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient({ crm_accounts: { data: null, error: { message: "db down" } } }, []) as never);
    await expect(fetchAccount("a1")).rejects.toThrow(/crm_accounts read failed/);
  });
  it("no row (PGRST116) is still not found", async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient({ crm_accounts: { data: null, error: { message: "no rows", code: "PGRST116" } } }, []) as never);
    expect(await fetchAccount("a1")).toBeNull();
  });
});
