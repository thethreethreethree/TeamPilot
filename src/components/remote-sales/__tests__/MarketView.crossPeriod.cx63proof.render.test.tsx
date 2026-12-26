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
type Pending = { competitor: string; days: number; resolve: (how?: "fail" | "lost") => void };
function stub() {
  const pending: Pending[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
      return new Promise((r, rej) =>
        pending.push({
          competitor: b.competitor,
          days: b.days,
          resolve: (how) => (how === "lost" ? rej(new TypeError("Failed to fetch")) : r(how === "fail" ? json({ error: "Couldn't write the battlecard." }, 500) : json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 }))),
        }));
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
const period = async (d: 30 | 90) => {
  fireEvent.click(screen.getByRole("button", { name: `${d} days` }));
  await waitFor(() => expect(screen.getByRole("button", { name: `${d} days` }).getAttribute("aria-pressed")).toBe("true"));
  await screen.findByText("Spectrum");
};

describe("cx63: MarketView battlecards across periods", () => {
  it("F1: pressing the same competitor in the other period while its first card is still being written never leaves a card spinning with every button off", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum"); // 90 days, in flight
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await period(30);
    press("Spectrum"); // 30 days: since supervisor round 63 runs are held per period, so this one is sent too
    await act(async () => { pending[0]!.resolve(); }); // the 90-day card comes back
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(pending.filter((p) => p.competitor === "Spectrum").map((p) => p.days)).toEqual([90, 30]);
    await act(async () => { pending[1]!.resolve(); }); // and the 30-day one
    const spinning = screen.queryByText(/Reading the calls that named Spectrum/);
    const verizonOff = (screen.getByText("Verizon").closest("tr")!.querySelector("button") as HTMLButtonElement).disabled;
    expect({ spinning: !!spinning, verizonOff }).toEqual({ spinning: false, verizonOff: false });
  });

  it("F2: a lost run for one period does not throw away the same competitor's written card from the other period", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    await period(30);
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 30 days/);
    await period(90);
    press("Spectrum"); // the 30-day card goes to "kept", a 90-day run starts
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: /Show the battlecard for Spectrum \(last 30 days\)/ }));
    await screen.findByText(/About Spectrum over 30 days/);
    await act(async () => { pending[1]!.resolve("lost"); }); // the 90-day answer never came back
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const shown = !!screen.queryByText(/About Spectrum over 30 days/);
    const offered = !!screen.queryByRole("button", { name: /Show the battlecard for Spectrum/ });
    expect(shown || offered).toBe(true);
  });
});
