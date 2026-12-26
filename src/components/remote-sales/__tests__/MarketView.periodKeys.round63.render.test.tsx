// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

/**
 * Supervisor round 63: a battlecard run is held per competitor and period, as kept cards are, and a failed one names the
 * period it was asked for when that is not the period chosen now.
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
type Pending = { competitor: string; days: number; resolve: (fail?: boolean | number) => void };
function stub() {
  const pending: Pending[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
      return new Promise((r) => pending.push({ ...b, resolve: (fail) => r(typeof fail === "number" ? json(null, fail) : fail ? json({ error: "Couldn't write the battlecard." }, 500) : json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 })) }));
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    return json(RES);
  }));
  return pending;
}
const press = (name: string) => fireEvent.click(screen.getByText(name).closest("tr")!.querySelector("button")!);
const period = async (d: 30 | 90) => {
  fireEvent.click(screen.getByRole("button", { name: `${d} days` }));
  await waitFor(() => expect(screen.getByRole("button", { name: `${d} days` }).getAttribute("aria-pressed")).toBe("true"));
  await screen.findByText("Spectrum");
};

describe("battlecards per competitor and period (supervisor round 63)", () => {
  it("a press for the other period while one is written sends it, and the first answer is kept, not left spinning", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await period(30);
    press("Spectrum");
    await waitFor(() => expect(pending.map((p) => p.days)).toEqual([90, 30]));
    await act(async () => { pending[0]!.resolve(); });
    await act(async () => { pending[1]!.resolve(); });
    expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/over 30 days/);
    expect(screen.getByRole("button", { name: "Show the battlecard for Spectrum (last 90 days)" })).toBeTruthy();
  });
  it("a failed card names its period when another period is chosen", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Verizon");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Verizon over 90 days/);
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Show the battlecard for Verizon" }));
    await act(async () => { pending[1]!.resolve(true); });
    expect(await screen.findByText("The battlecard for Spectrum was not written: Couldn't write the battlecard.")).toBeTruthy();
    await period(30);
    expect(screen.getByText("The battlecard for Spectrum (last 90 days) was not written: Couldn't write the battlecard.")).toBeTruthy();
  });
  it("a run lost for one period keeps that competitor's button off in that period only (mutation J6, round 63)", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Spectrum");
    press("Spectrum");
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => { pending[0]!.resolve(504); });
    const btn = (name: string) => screen.getByText(name).closest("tr")!.querySelector("button")! as HTMLButtonElement;
    await waitFor(() => expect(btn("Spectrum").disabled).toBe(true));
    expect(btn("Verizon").disabled).toBe(false);
    await period(30);
    expect(btn("Spectrum").disabled).toBe(false);
    await period(90);
    expect(btn("Spectrum").disabled).toBe(true);
  });
});
