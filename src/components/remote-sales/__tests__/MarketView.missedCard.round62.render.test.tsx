// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

/** Supervisor round 62: a battlecard that fails while another competitor's card is shown is said, not dropped in silence. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const RES = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
const press = (name: string) => fireEvent.click(screen.getByText(name).closest("tr")!.querySelector("button")!);

describe("a battlecard that failed out of sight (supervisor round 62)", () => {
  it("is said in a line, and goes once that competitor's card is written", async () => {
    const pending: Array<{ competitor: string; resolve: () => void }> = [];
    let fail = true;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/coach/remote/market/battlecard") {
        const competitor = JSON.parse(String(init!.body)).competitor as string;
        const bad = competitor === "Spectrum" && fail;
        return new Promise((r) => pending.push({ competitor, resolve: () => r(bad ? json({ error: "Couldn't read the calls." }, 400) : json({ answer: `About ${competitor}.`, citations: [], calls: 3 })) }));
      }
      if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
      return json(RES);
    }));
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    press("Spectrum");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press("Verizon");
    await act(async () => { pending[0]!.resolve(); });
    expect(screen.getByRole("alert").textContent).toMatch(/The battlecard for Spectrum was not written: Couldn't read the calls\./);
    await act(async () => { pending[1]!.resolve(); });
    expect(screen.getByRole("region", { name: "Battlecard: Verizon" }).textContent).toMatch(/About Verizon\./);
    fail = false;
    press("Spectrum");
    expect(pending).toHaveLength(3);
    await act(async () => { pending[pending.length - 1]!.resolve(); });
    expect(screen.queryByText(/The battlecard for Spectrum was not written/)).toBeNull();
  });
});
