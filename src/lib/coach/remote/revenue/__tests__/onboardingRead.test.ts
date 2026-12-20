import { describe, it, expect } from "vitest";
import { OnboardingReadError, accountOnboarding } from "../onboardingRead";

/**
 * One account's onboarding (0541). Pinned (review 2026-12-20): the account's deals are read in full, so a won deal past
 * the first 1,000 still makes it a customer; a failed deal page throws, never "not a customer".
 */
const fake = (deals: Array<{ status: string; close_date: string | null }>, failAt?: number) => {
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null, error: null });
    q.range = async (f: number, t: number) => {
      if (table === "remote_prospects_current") {
        if (failAt !== undefined && f >= failAt) return { data: null, error: { message: "boom" } };
        return { data: deals.slice(f, t + 1), error: null };
      }
      return { data: [], error: null };
    };
    return q;
  };
  return { from } as never;
};

describe("accountOnboarding", () => {
  const many = Array.from({ length: 1200 }, () => ({ status: "lost", close_date: null as string | null }));
  it("a won deal past the first 1,000 makes the account a customer", async () => {
    const deals = [...many];
    deals[1100] = { status: "won", close_date: new Date().toISOString().slice(0, 10) };
    const r = await accountOnboarding(fake(deals), "a1");
    expect(r.status).toBe("onboarding");
  });
  it("a failed later deal page throws, never a non-customer", async () => {
    await expect(accountOnboarding(fake(many, 1000), "a1")).rejects.toBeInstanceOf(OnboardingReadError);
  });
});
