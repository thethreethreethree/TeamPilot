// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * cx61 proof: KeptAskPipeline lives inside the Board branch only, so Board -> Forecast (or Calendar) -> Board unmounts it
 * and the paid pipeline answer, saved nowhere, is gone. Round 60 kept it across Mine/Team/person but not across the view
 * switch two buttons away.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const P = (id: string, name: string) => ({
  id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: 100, nextCallDate: null, lastCallAt: null,
  callCount: 0, createdAt: "2026-11-01T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null,
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("RemotePipeline Ask across a view switch (cx61 proof)", () => {
  it("keeps the paid answer after Board -> Forecast -> Board", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("ask-pipeline") && init?.method === "POST") return json({ answer: "Openco has stalled.", citations: [], prospects: 1, capped: false });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [P("o1", "Openco")], totals: { open: { count: 1, amount: 100 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    await screen.findAllByText("Openco");
    fireEvent.change(screen.getByLabelText("Question about this pipeline"), { target: { value: "Which deals stall?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    await screen.findByText("Openco has stalled.");
    fireEvent.click(screen.getByRole("button", { name: "Forecast" }));
    // Round 61: kept, but out of sight on Forecast.
    expect(screen.getAllByText("Openco has stalled.").every((el) => el.closest("[hidden]"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    await waitFor(() => expect(screen.getByLabelText("Question about this pipeline")).toBeTruthy());
    expect(screen.queryByText("Openco has stalled.")).not.toBeNull();
  });
});
