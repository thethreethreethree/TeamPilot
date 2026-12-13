// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { StageChecklist } from "../StageChecklist";

/** The stage checklist on a deal (0482, C-DEAL-77). Pinned: ticks per item and a count per stage; hidden with no gated stage; a failed read says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const stub = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("StageChecklist", () => {
  it("each gated stage with its items heard or not", async () => {
    stub({ stages: [{ id: "s2", name: "Contract", items: [{ id: "a", name: "Anyone else", heard: true }, { id: "b", name: "Budget", heard: false }] }] });
    render(<StageChecklist dealId="d1" currentStage="Discovery" />);
    expect(await screen.findByText(/1 of 2 heard/)).toBeTruthy();
    expect(screen.getByText("Anyone else").parentElement?.textContent).toMatch(/heard$/);
    expect(screen.getByText("Budget").parentElement?.textContent).toMatch(/not heard yet$/);
  });
  it("all heard reads ready", async () => {
    stub({ stages: [{ id: "s2", name: "Contract", items: [{ id: "a", name: "Anyone else", heard: true }] }] });
    render(<StageChecklist dealId="d1" currentStage="Discovery" />);
    expect(await screen.findByText(/1 of 1 heard · ready/)).toBeTruthy();
  });
  it("no gated stage shows nothing; a failed read says so", async () => {
    stub({ stages: [] });
    const { container } = render(<StageChecklist dealId="d1" currentStage={null} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
    cleanup();
    stub({ error: "x" }, 500);
    render(<StageChecklist dealId="d1" currentStage={null} />);
    expect(await screen.findByText(/Couldn.t load the stage checklist/)).toBeTruthy();
  });
});
