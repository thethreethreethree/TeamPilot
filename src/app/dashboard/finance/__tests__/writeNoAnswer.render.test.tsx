// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * A finance write whose answer was lost (no answer, a gateway page) may have been made. It used to be told as a failure
 * ("Couldn't create period", "Could not reach the server"), so a second press made a second period, card or bill.
 * It now says it may have gone through, reads the list again, and keeps what was typed (2026-12-24 sendJson sweep).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import PeriodsPage from "../periods/page";
import CardsPage from "../cards/page";
import BudgetsPage from "../budgets/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.error.mockReset();
  toast.success.mockReset();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Write = "drop" | "gateway" | "refused";
function serve(write: Write, list: Record<string, unknown>) {
  const reads = { n: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    const m = (init?.method ?? "GET").toUpperCase();
    if (m !== "GET") {
      if (write === "drop") throw new TypeError("Failed to fetch");
      if (write === "gateway") return new Response("<html>502 Bad Gateway</html>", { status: 502 });
      return json({ error: "That period overlaps another." }, 409);
    }
    reads.n += 1;
    return json(list);
  }));
  return reads;
}

async function createPeriod() {
  render(<PeriodsPage />);
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "2027" } });
  fireEvent.change(screen.getByLabelText("Period start"), { target: { value: "2027-01-01" } });
  fireEvent.change(screen.getByLabelText("Period end"), { target: { value: "2027-12-31" } });
  fireEvent.click(screen.getByRole("button", { name: /Create/ }));
}

describe("finance periods: creating one whose answer was lost", () => {
  for (const write of ["drop", "gateway"] as const) {
    it(`${write}: not called a failure, the list is read again, and the form keeps what was typed`, async () => {
      const reads = serve(write, { periods: [] });
      await createPeriod();
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not sure it went through", expect.stringMatching(/may have gone through/)));
      await waitFor(() => expect(reads.n).toBe(2));
      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("2027");
    });
  }
  it("a refusal is still a refusal, in the route's words, with no extra read", async () => {
    const reads = serve("refused", { periods: [] });
    await createPeriod();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't create period", "That period overlaps another."));
    expect(reads.n).toBe(1);
  });
});

describe("finance cards: registering one whose answer was lost", () => {
  it("says it may have gone through and reads the cards again", async () => {
    const reads = serve("drop", { cards: [] });
    render(<CardsPage />);
    fireEvent.change(await screen.findByPlaceholderText("Ops Amex"), { target: { value: "Ops Amex" } });
    fireEvent.change(screen.getByPlaceholderText("4321"), { target: { value: "4321" } });
    fireEvent.click(screen.getByRole("button", { name: /Register card/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/may have gone through/)));
    await waitFor(() => expect(reads.n).toBe(2));
    expect((screen.getByPlaceholderText("Ops Amex") as HTMLInputElement).value).toBe("Ops Amex");
  });
});

describe("budgets: a threshold save whose answer was lost", () => {
  it("does not say 'it's still N%': it reads the saved value again and says so", async () => {
    let stored = 25;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        stored = 40; // it went through; the answer did not come back
        throw new TypeError("Failed to fetch");
      }
      if (/\/api\/finance\/budgets\/b1/.test(url)) return json({ lines: [] });
      if (url.includes("/api/finance/budgets")) return json({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }], varianceAlertPct: stored });
      if (url.includes("/api/finance/accounts")) return json({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] });
      if (url.includes("/api/finance/dimensions")) return json({ costCenters: [] });
      return json({ runway: null });
    }));
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    const input = (await screen.findByLabelText("Variance alert threshold, percent")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.blur(input);
    expect(await screen.findByText(/the threshold may have been saved\. What is shown is the saved value, read again/)).toBeTruthy();
    expect(screen.queryByText(/It's still/)).toBeNull();
    await waitFor(() => expect((screen.getByLabelText("Variance alert threshold, percent") as HTMLInputElement).value).toBe("40"));
  });
});
