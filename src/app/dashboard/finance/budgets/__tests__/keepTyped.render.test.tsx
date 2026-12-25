// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
/** Every POST waits for release(); reads answer from `reads`. */
function stub(reads: (url: string) => unknown) {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      await new Promise<void>((r) => { st.release = r; });
      return json({ ok: true, id: "new1" });
    }
    return json(reads(url));
  }));
  return st;
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
import BudgetsPage from "../page";

// Sweep 2026-12-25: a budget name or line amount changed while it saved was wiped when it answered.
const reads = (url: string) =>
  /\/api\/finance\/budgets\/b1/.test(url) ? { lines: [] }
    : url.includes("/api/finance/budgets") ? { budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarterly", status: "draft" }], varianceAlertPct: 10 }
    : url.includes("/accounts") ? { accounts: [{ id: "a1", code: "6000", name: "Supplies", type: "expense", is_active: true }] }
    : url.includes("/dimensions") ? { costCenters: [] }
    : url.includes("/runway") ? { runway: null }
    : {};

describe("Budgets: what was typed during a save", () => {
  it("a budget name typed while one saved is kept", async () => {
    const st = stub(reads);
    render(<BudgetsPage />);
    await screen.findByText(/Plan A/);
    fireEvent.change(box("Budget name"), { target: { value: "Plan B" } });
    fireEvent.click(screen.getByRole("button", { name: /New/ }));
    fireEvent.change(box("Budget name"), { target: { value: "Plan C" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Budget created"));
    expect(box("Budget name").value).toBe("Plan C");
  });

  it("a line amount typed while one saved is kept", async () => {
    const st = stub(reads);
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByLabelText("Budget amount");
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(box("Budget amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Save line/ }));
    fireEvent.change(box("Budget amount"), { target: { value: "200" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Budget line saved"));
    expect(box("Budget amount").value).toBe("200");
  });
});
