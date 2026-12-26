import { NextResponse } from "next/server";
import type { SalesCoachManager } from "@/lib/api/requireSalesCoachManager";

/**
 * A vi.mock body for "@/lib/api/requireSalesCoachManager" (review round 48): route tests give the manager-or-null
 * answer they always gave, and salesCoachManagerOrRefusal follows it, reading the mock at call time so a test's
 * mockResolvedValue on requireSalesCoachManager still decides it. Null is a signed-in caller who is not a manager (the
 * 403); the signed-out 401 is pinned against the real helper in salesCoachManagerRefusal.routes.test.ts.
 *
 *   vi.mock("@/lib/api/requireSalesCoachManager", async () =>
 *     (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => null)));
 */
export function salesCoachManagerMock(require: (req: Request) => Promise<unknown>) {
  const mod = {
    requireSalesCoachManager: require,
    MANAGERS_ONLY: "Managers only.",
    salesCoachManagerOrRefusal: async (req: Request, notManager = "Managers only."): Promise<SalesCoachManager | NextResponse> =>
      ((await mod.requireSalesCoachManager(req)) as SalesCoachManager | null | undefined) ?? NextResponse.json({ error: notManager }, { status: 403 }),
  };
  return mod;
}
