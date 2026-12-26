// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const RES = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
type Pending = { competitor: string; days: number; resolve: (how?: "fail" | "lost") => void };
function stub() {
  const pending: Pending[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") {
      const b = JSON.parse(String(init!.body)) as { competitor: string; days: number };
      return new Promise((r, rej) => pending.push({ competitor: b.competitor, days: b.days, resolve: (how) => how === "lost" ? rej(new TypeError("Failed to fetch")) : r(how === "fail" ? json({ error: "Couldn't write the battlecard." }, 500) : json({ answer: `About ${b.competitor} over ${b.days} days.`, citations: [], calls: 3 })) }));
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    return json(RES);
  }));
  return pending;
}
const press = (name: string) => { const row = screen.getByText(name).closest("tr")!; fireEvent.click(row.querySelector("button")!); };
const to30 = async () => {
  fireEvent.click(screen.getByRole("button", { name: "30 days" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "30 days" }).getAttribute("aria-pressed")).toBe("true"));
  await screen.findByText("Spectrum");
};

describe("sup63 probes", () => {
  it("A: a kept 30-day card opened while the 90-day one for the same competitor runs survives that run being lost", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    await to30();
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 30 days/);
    fireEvent.click(screen.getByRole("button", { name: "90 days" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "90 days" }).getAttribute("aria-pressed")).toBe("true"));
    await screen.findByText("Spectrum");
    press("Spectrum"); // 90-day run; the 30-day card goes to the kept line
    expect(pending[1]!.days).toBe(90);
    fireEvent.click(await screen.findByRole("button", { name: /Show the battlecard for Spectrum/ }));
    await screen.findByText(/About Spectrum over 30 days/);
    await act(async () => { pending[1]!.resolve("lost"); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    // The paid 30-day card must still be on screen (or at least kept).
    const still = !!screen.queryByText(/About Spectrum over 30 days/) || !!screen.queryByRole("button", { name: /Show the battlecard for Spectrum/ });
    expect(still).toBe(true);
  });

  it("B: closing a running card, changing the period and pressing the same competitor never leaves a spinner for a run never sent", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum"); // 90 days
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await to30();
    press("Spectrum"); // 30 days
    const sent30 = pending.some((p) => p.competitor === "Spectrum" && p.days === 30);
    await act(async () => { pending[0]!.resolve(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const spinning = !!screen.queryByText(/Reading the calls that named Spectrum/);
    const battleButtonsDisabled = screen.getAllByRole("button", { name: "Battlecard" }).every((b) => (b as HTMLButtonElement).disabled);
    // Either the 30-day run was sent, or no spinner claims it is being read.
    expect({ sent30, spinning, battleButtonsDisabled }).toEqual({ sent30: sent30, spinning: sent30, battleButtonsDisabled: sent30 });
  });
});
