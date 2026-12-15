// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";

/** Audit 2026-12-15: a backward date range says why no call can match, instead of leaving "No calls match" alone. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Search — a backward date range", () => {
  it("says the To date is before the From date", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?from=2026-11-10&to=2026-11-01");
    vi.stubGlobal("fetch", vi.fn(() => json({ rows: [], searches: [], trackers: [], members: [], available: true })));
    render(<SearchCallsPage />);
    expect(await screen.findByText(/To date is before the From date, so no call can match/)).toBeTruthy();
  });
  it("an ordered range shows no notice", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?from=2026-11-01&to=2026-11-10");
    vi.stubGlobal("fetch", vi.fn(() => json({ rows: [], searches: [], trackers: [], members: [], available: true })));
    render(<SearchCallsPage />);
    await screen.findByText(/No calls match/);
    expect(screen.queryByText(/no call can match/)).toBeNull();
  });
});
