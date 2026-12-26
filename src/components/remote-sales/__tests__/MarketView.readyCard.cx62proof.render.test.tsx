// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const RES = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
type Pending = { competitor: string; days: number; resolve: (fail?: boolean) => void };
function stub() {
  const pending: Pending[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
      return new Promise((r) => pending.push({ competitor: b.competitor, days: b.days, resolve: (fail) => r(fail ? json({ error: "Couldn't write the battlecard." }, 500) : json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 })) }));
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    return json(RES);
  }));
  return pending;
}
const press = (name: string) => {
  const row = screen.getByText(name).closest("tr")!;
  fireEvent.click(row.querySelector("button")!);
};

describe("cx62: battlecards kept while another is shown", () => {
  it("pressing Battlecard after changing the period writes it for that period, not the kept card from the other period", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 90 days/);
    press("Verizon");
    await act(async () => { pending[1]!.resolve(); });
    await screen.findByText(/About Verizon over 90 days/);
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "30 days" }).getAttribute("aria-pressed")).toBe("true"));
    await screen.findByText("Spectrum");
    press("Spectrum");
    // The press asked for the last 30 days: the kept 90-day card must not be presented as its answer.
    await waitFor(() => expect(pending.some((p) => p.competitor === "Spectrum" && p.days === 30) || !screen.queryByText(/About Spectrum over 90 days/)).toBe(true), { timeout: 500 });
  });

  it("a card that failed while another competitor's card is shown says so", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press("Verizon");
    await act(async () => { pending[0]!.resolve(true); });
    await act(async () => { pending[1]!.resolve(); });
    await screen.findByText(/About Verizon over 90 days/);
    const said = screen.queryAllByRole("alert").concat(screen.queryAllByRole("status")).some((el) => /Spectrum/.test(el.textContent ?? ""));
    expect(said).toBe(true);
  });
});
