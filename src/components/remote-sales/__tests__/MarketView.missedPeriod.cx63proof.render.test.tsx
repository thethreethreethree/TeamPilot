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

describe("cx63: MarketView missed line", () => {
  it("F7: a failed card for one period does not say the competitor's battlecard was not written while its card for the other period is on screen", async () => {
    const pending = stub();
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    await period(30);
    press("Spectrum");
    await act(async () => { pending[0]!.resolve(); });
    await screen.findByText(/About Spectrum over 30 days/);
    await period(90);
    press("Spectrum"); // 30-day card kept, 90-day run starts
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: /Show the battlecard for Spectrum \(last 30 days\)/ }));
    await screen.findByText(/About Spectrum over 30 days/);
    await act(async () => { pending[1]!.resolve("fail"); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const line = screen.getAllByRole("alert").map((el) => el.textContent ?? "").find((t) => /battlecard for Spectrum.* was not written/.test(t));
    expect(line).toBeTruthy();
    // A Spectrum battlecard IS on screen (30 days): the line must say which period failed.
    expect(line).toMatch(/90 days/);
  });
});
