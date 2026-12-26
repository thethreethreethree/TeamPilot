// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/**
 * Cross-exam round 60 (inferred there, fixed here): closing a battlecard while it was written and opening another let the
 * first answer land on top of the second card, then the second answer replaced it, so a paid card was lost. Pressing a
 * second competitor's Battlecard also threw the shown card away. Both are now kept and shown again without paying.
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
type Pending = { competitor: string; resolve: () => void };
function stub() {
  const pending: Pending[] = [];
  const paid: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const competitor = JSON.parse(String(init!.body)).competitor as string;
      paid.push(competitor);
      return new Promise((r) => pending.push({ competitor, resolve: () => r(json({ answer: `About ${competitor}.`, citations: [], calls: 3 })) }));
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    return json(RES);
  }));
  return { pending, paid };
}
const press = (name: string) => {
  const row = screen.getByText(name).closest("tr")!;
  fireEvent.click(row.querySelector("button")!);
};
const answer = async (p: Pending) => { await act(async () => { p.resolve(); }); };

describe("a battlecard never lost to another one (round 61)", () => {
  it("an answer that comes back while another card is shown is kept, offered, and shown without paying", async () => {
    const { pending, paid } = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press("Verizon");
    await answer(pending[0]!);
    const shown = screen.getByRole("region", { name: /^Battlecard:/ });
    expect(shown.getAttribute("aria-label")).toBe("Battlecard: Verizon");
    expect(shown.textContent).not.toMatch(/About Spectrum/);
    expect(hasUnsentTyping()).toBe(true);
    await answer(pending[1]!);
    expect(screen.getByRole("region", { name: "Battlecard: Verizon" }).textContent).toMatch(/About Verizon\./);
    fireEvent.click(screen.getByRole("button", { name: "Show the battlecard for Spectrum" }));
    expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/About Spectrum\./);
    // The Verizon card it replaced is kept in turn.
    expect(screen.getByRole("button", { name: "Show the battlecard for Verizon" })).toBeTruthy();
    expect(paid).toEqual(["Spectrum", "Verizon"]);
  });
  it("pressing another competitor's Battlecard keeps the shown card; its own Battlecard shows it again for free", async () => {
    const { pending, paid } = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    await answer(pending[0]!);
    await screen.findByText(/About Spectrum\./);
    press("Verizon");
    await answer(pending[1]!);
    await screen.findByText(/About Verizon\./);
    press("Spectrum");
    expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/About Spectrum\./);
    expect(paid).toEqual(["Spectrum", "Verizon"]);
  });
  it("an answer for a card closed while written, with nothing else shown, opens again", async () => {
    const { pending } = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await answer(pending[0]!);
    await waitFor(() => expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/About Spectrum\./));
    expect(screen.queryByText(/Also written, kept here/)).toBeNull();
  });
  it("Close lets the update go only once nothing written is kept", async () => {
    const { pending } = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    await answer(pending[0]!);
    await screen.findByText(/About Spectrum\./);
    press("Verizon");
    await answer(pending[1]!);
    await screen.findByText(/About Verizon\./);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show the battlecard for Spectrum" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(hasUnsentTyping()).toBe(false);
  });
});
