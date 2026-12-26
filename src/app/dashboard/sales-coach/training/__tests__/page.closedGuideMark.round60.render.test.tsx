// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor round 60: the guide's mark was dropped when Learn was closed, yet the guide stays in memory and opening
 * Learn again shows it without paying. A reload then lost it. It stays marked while loaded, open or closed.
 */
vi.mock("@/components/sales-coach/TeamTrainingBriefPanel", () => ({ TeamTrainingBriefPanel: () => null }));
afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const FOCUS = "Ask for the decision on the first visit";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const GUIDE = { overview: "Name the decision early.", keyMoves: ["Ask who else decides."], watchOuts: [], exampleLines: [] };

describe("Training: a loaded guide stays marked when Learn is closed (supervisor round 60)", () => {
  it("marked open, still marked closed, and reopening pays nothing", async () => {
    const paid: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/coach/sales-session/coaching-material" && init?.method === "POST") { paid.push(1); return json({ material: GUIDE }); }
      if (url === "/api/coach/sales-session/coach-assessment") return json({ error: "Managers only." }, 403);
      if (url === "/api/coach/sales-session/my-training") return json({ dissectCount: 2, growthAreas: [FOCUS], strategies: [], strengths: [] });
      return json({});
    }));
    const { default: TrainingPage } = await import("../page");
    const { container } = render(<TrainingPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Learn/ }));
    await screen.findByText("Name the decision early.");
    expect(container.querySelector('[data-unsent="result"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Learn/ }));
    expect(screen.queryByText("Name the decision early.")).toBeNull();
    expect(container.querySelector('[data-unsent="result"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Learn/ }));
    expect(await screen.findByText("Name the decision early.")).toBeTruthy();
    expect(paid).toHaveLength(1);
  });
});
