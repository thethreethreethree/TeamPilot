// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** The quarter strip reads the company's today from the pipeline, not the browser's clock (review 2026-12-20). */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const TOTALS = { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("company today", () => {
  it("on the browser's Jan 1, the company's Dec 31 keeps the quarter strip on Q4", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 1, 9, 0, 0));
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [], coOwned: [], totals: TOTALS, viewerId: "me", today: "2026-12-31" });
      if (url.startsWith("/api/coach/remote/forecast")) return json({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] });
      return json({});
    }));
    render(<RemotePipeline />);
    const strip = await screen.findByRole("region", { name: "This quarter" });
    expect(strip.textContent).toContain("2026 Q4");
    const calls = (fetch as unknown as { mock: { calls: Array<[string]> } }).mock.calls.map((c) => c[0]);
    expect(calls).toContain("/api/coach/remote/forecast?period=2026-Q4");
  });
});
