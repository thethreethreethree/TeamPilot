import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { companyFinanceToday } from "../companyToday";

const db = (res: { data: unknown; error: unknown }) => ({ rpc: vi.fn(async () => res) }) as unknown as SupabaseClient;

describe("companyFinanceToday", () => {
  // A fixed clock, so the UTC fallback is a known day and cannot cross midnight mid-test.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-06-15T23:30:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("returns the database's company day", async () => {
    const d = db({ data: "2026-12-25", error: null });
    expect(await companyFinanceToday(d, "c1", "t")).toBe("2026-12-25");
    expect((d as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("fin_company_today", { p_company: "c1" });
  });
  it("a failed read is logged and gives the UTC day", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await companyFinanceToday(db({ data: null, error: { message: "boom" } }), "c1", "t")).toBe("2026-06-15");
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
  it("an answer that is not a day gives the UTC day", async () => {
    expect(await companyFinanceToday(db({ data: 20261225, error: null }), "c1", "t")).toBe("2026-06-15");
  });
});
