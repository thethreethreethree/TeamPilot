// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

/**
 * Review round 62: the "Also written" line offers every kept battlecard except the one already shown, and it stays on
 * screen when a later read of the period leaves no table to draw it under.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const RES = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
function stub(periodFails: () => boolean) {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const competitor = JSON.parse(String(init!.body)).competitor as string;
      return json({ answer: `About ${competitor}.`, citations: [], calls: 3 });
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    if (periodFails()) return json({ error: "Couldn't load." }, 500);
    return json(RES);
  }));
}
const press = (name: string) => {
  const row = screen.getByText(name).closest("tr")!;
  fireEvent.click(row.querySelector("button")!);
};

describe("the kept battlecards line (review round 62)", () => {
  it("offers the card that was replaced and never the card on screen", async () => {
    stub(() => false);
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    await screen.findByText(/About Spectrum\./);
    press("Verizon");
    await screen.findByText(/About Verizon\./);
    expect(screen.getByRole("button", { name: "Show the battlecard for Spectrum" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show the battlecard for Verizon/ })).toBeNull();
  });
  it("stays on screen when the next period's read fails and no table is drawn", async () => {
    let fail = false;
    stub(() => fail);
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    await screen.findByText(/About Spectrum\./);
    press("Verizon");
    await screen.findByText(/About Verizon\./);
    fail = true;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "30 days" })); });
    await waitFor(() => expect(screen.queryByRole("table")).toBeNull());
    expect(screen.getByRole("button", { name: /Show the battlecard for Spectrum/ })).toBeTruthy();
  });
  it("a card for the other period, opened while this one was written, is not replaced when it lands", async () => {
    const pending: Array<{ days: number; resolve: () => void }> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/coach/remote/market/battlecard") {
        const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
        return new Promise((r) => pending.push({ days: b.days, resolve: () => r(json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 })) }));
      }
      if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
      return json(RES);
    }));
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "30 days" }).getAttribute("aria-pressed")).toBe("true"));
    await screen.findByText("Spectrum");
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 30 days/);
    fireEvent.click(screen.getByRole("button", { name: "90 days" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "90 days" }).getAttribute("aria-pressed")).toBe("true"));
    await screen.findByText("Spectrum");
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /Show the battlecard for Spectrum/ }));
    await screen.findByText(/About Spectrum over 30 days/);
    await act(async () => { pending[1]!.resolve(); });
    expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/over 30 days/);
    expect(screen.getByRole("button", { name: /Show the battlecard for Spectrum/ })).toBeTruthy();
  });
});
