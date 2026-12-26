// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

/** Cross-exam round 63 survivors: the period on a card written for another one, the shown card not offered again, and a
 * failure said when the market table is not drawn. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const FULL = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
const EMPTY = { calls: 0, withIntel: 0, closed: 0, winRate: null, topics: [], competitors: [] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
type Pending = { competitor: string; days: number; resolve: (fail?: boolean) => void };
function stub(emptyAt30 = false) {
  const pending: Pending[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
      return new Promise((r) => pending.push({ ...b, resolve: (fail) => r(fail ? json({ error: "Couldn't write the battlecard." }, 500) : json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 })) }));
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    return json(emptyAt30 && /days=30/.test(url) ? EMPTY : FULL);
  }));
  return pending;
}
const press = (name: string) => fireEvent.click(screen.getByText(name).closest("tr")!.querySelector("button")!);
const period = async (d: 30 | 90) => {
  fireEvent.click(screen.getByRole("button", { name: `${d} days` }));
  await waitFor(() => expect(screen.getByRole("button", { name: `${d} days` }).getAttribute("aria-pressed")).toBe("true"));
};

describe("MarketView battlecards (cross-exam round 63 survivors)", () => {
  it("a card kept on screen after the period changes says which period it was written for", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 90 days/);
    expect(screen.queryByText(/written for the last/)).toBeNull();
    await period(30);
    await screen.findByText("Spectrum");
    expect(screen.getByText(/written for the last 90 days/)).toBeTruthy();
  });
  it("the card on screen is not also offered as a kept card to show", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 90 days/);
    expect(screen.queryByRole("button", { name: /Show the battlecard for Spectrum/ })).toBeNull();
    // Pressed again: the card it replaces is kept under the same competitor and period while the new one is written, and
    // is still not offered beside the busy card.
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(screen.queryByRole("button", { name: /Show the battlecard for Spectrum/ })).toBeNull();
  });
  it("a failure is said when the period chosen meanwhile has no table to draw", async () => {
    const pending = stub(true);
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press("Verizon"); // shown while Spectrum's run is still written, so Spectrum's failure is a line, not the card
    await waitFor(() => expect(pending).toHaveLength(2));
    await period(30);
    await waitFor(() => expect(screen.queryByText("Spectrum")).toBeNull());
    await act(async () => { pending[0]!.resolve(true); });
    expect(await screen.findByText(/The battlecard for Spectrum \(last 90 days\) was not written/)).toBeTruthy();
  });
});
