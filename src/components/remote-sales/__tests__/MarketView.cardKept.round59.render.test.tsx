// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

// Review round 59: a paid battlecard stays on screen when the competitors table goes away (another period with no
// competitor, or a recount that fails), and the update hold is on exactly while its text is shown.
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const WITH = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [{ name: "Spectrum", calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] }] };
const NONE = { ...WITH, competitors: [] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
function stub(thirty: "none" | "fail") {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/coach/remote/market/battlecard") return json({ answer: "Price went up on renewal.", citations: [], calls: 3 });
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    if (url.includes("days=30")) return thirty === "none" ? json(NONE) : json({ error: "boom" }, 500);
    void init;
    return json(WITH);
  }));
}
async function drafted() {
  render(<MarketView module="remote_sales" />);
  fireEvent.click(await screen.findByRole("button", { name: "Battlecard" }));
  const card = await screen.findByRole("region", { name: "Battlecard: Spectrum" });
  await waitFor(() => expect(card.textContent).toMatch(/Price went up on renewal/));
  expect(hasUnsentTyping()).toBe(true);
}

describe("the battlecard outlives its table (round 59)", () => {
  for (const thirty of ["none", "fail"] as const) {
    it(`stays shown and held after switching to a period that ${thirty === "none" ? "names no competitor" : "fails to load"}`, async () => {
      stub(thirty);
      await drafted();
      fireEvent.click(screen.getByRole("button", { name: "30 days" }));
      await waitFor(() => expect(screen.queryByRole("table")).toBeNull());
      expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/Price went up on renewal/);
      expect(hasUnsentTyping()).toBe(true);
    });
  }
  it("is drawn once, and Close lets the update go", async () => {
    stub("none");
    await drafted();
    expect(screen.getAllByRole("region", { name: "Battlecard: Spectrum" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(hasUnsentTyping()).toBe(false);
  });
});
