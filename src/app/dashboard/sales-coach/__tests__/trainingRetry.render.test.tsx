// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * 2026-12-24 sweep: the Training page told a reader to refresh when it failed, and a guide that failed said only to try
 * again in a moment. Both lines now have Try again, which reads once more.
 */
vi.mock("@/components/sales-coach/TeamTrainingBriefPanel", () => ({ TeamTrainingBriefPanel: () => null }));

import TrainingPage from "../training/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const alertWith = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;

describe("Training page failure lines offer Try again", () => {
  it("a failed first read has Try again, which shows the team when it reads, and the line goes", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("coach-assessment")) return fail ? json({}, 500) : json({ team: [{ agentId: "a1", agentName: "Dana Reyes", dissectCount: 2, growthAreas: ["Open with a question"], strategies: [] }] });
      return json({}, 404);
    }));
    render(<TrainingPage />);
    const line = await alertWith(/Couldn.t load training right now/);
    expect(line.textContent).not.toMatch(/refresh/);
    fail = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Dana Reyes")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load training right now/)).toBeNull();
  });

  it("a guide that failed to load has Try again, which asks for it again and shows it", async () => {
    let guideFails = true;
    let guideAsks = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("coach-assessment")) return json({}, 403);
      if (u.includes("my-training")) return json({ dissectCount: 1, growthAreas: ["Open with a question"], strategies: [] });
      if (u.includes("coaching-material")) {
        guideAsks += 1;
        // A refusal with a sentence (sweep 2026-12-26: an empty 500 may still be writing, so it is held, not offered again).
        return guideFails ? json({ error: "Couldn't load a guide right now." }, 500) : json({ material: { overview: "Lead with curiosity.", keyMoves: [], watchOuts: [], exampleLines: [] } });
      }
      return json({}, 404);
    }));
    render(<TrainingPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Learn/ }));
    const line = await alertWith(/Couldn.t load a guide right now/);
    guideFails = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Lead with curiosity.")).toBeTruthy();
    expect(guideAsks).toBe(2);
  });
});
