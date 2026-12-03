// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Phase 22a (2026-12-03): Search's Ask is the shared Ask box — the newest 10 results, or a deep read past 10. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const rows = Array.from({ length: 14 }, (_, i) => ({ sessionId: `s${i}`, repName: "Ana", channel: "phone", callLabel: `Call ${i}`, startedAt: "2026-12-01T10:00:00Z", outcome: null, score: null, hits: [] }));

describe("Search — Ask about these calls", () => {
  it("asks the newest 10 results, and offers all 14 deep", async () => {
    const asks: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string; body?: string }) => {
      if (u === "/api/coach/remote/ask") return (asks.push(JSON.parse(init!.body!)), json({ answer: "Price.", citations: [] }));
      return json({ rows, searches: [], trackers: [], members: [], available: true });
    }));
    render(<SearchCallsPage />);
    const form = await screen.findByRole("form", { name: "Ask about these calls" });
    expect(form.textContent).toMatch(/the 10 most recent of 14 calls/);
    expect(screen.getByLabelText(/Ask all 14 calls \(deep/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "What about price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(asks).toEqual([{ question: "What about price?", sessionIds: rows.slice(0, 10).map((r) => r.sessionId) }]));
  });
});
