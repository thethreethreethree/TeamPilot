// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 36, D3: a prospect whose add got no answer, and that the list read again does not show, left Add to
 * pipeline live with the same name; the route makes a new deal on every add, so one more press made two.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";
import { PROSPECTS_ROUTE_MAX_S } from "@/lib/coach/remote/prospectsRouteWindow";

// Review round 47: a lost add is judged against the prospects route's time, so each lost POST here comes back after
// that time plus the margin (a read inside it: RemotePipeline.addWindow.round47).
const realNow = Date.now.bind(Date);
let skew = 0;
const late = () => { skew += (PROSPECTS_ROUTE_MAX_S + 16) * 1000; };
beforeEach(() => { skew = 0; vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew); });
afterEach(() => { vi.restoreAllMocks(); });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));

describe("adding a prospect after a lost answer (round 36)", () => {
  it("the list read again does not show it: Add turns into a deliberate again-anyway (sweep 2026-12-25)", async () => {
    const seen = { posts: 0, reads: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; late(); throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) { seen.reads += 1; return list(); }
      return new Response(JSON.stringify({}));
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    const add = () => screen.getByRole("button", { name: /Add to pipeline|Adding/ }) as HTMLButtonElement;
    fireEvent.click(add());
    expect(await screen.findByText(/the list read again does not show this prospect, so it was probably not added\. Press Add to pipeline again anyway/)).toBeTruthy();
    expect(add().textContent).toBe("Add to pipeline again anyway");
    fireEvent.click(add());
    await waitFor(() => expect(seen.posts).toBe(2));
    expect(screen.queryByText(/change the name/)).toBeNull();
  });
});
