// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/**
 * The stages editor (2026-12-15): when the tracker list can't be read, the checklists are hidden — so it says so,
 * instead of every stage reading as having no checklist. A read that works shows the checklist picker and no notice.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(trackersOk: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/api/coach/remote/trackers")) {
        return trackersOk
          ? new Response(JSON.stringify({ trackers: [{ id: "t1", name: "Budget", active: true }] }))
          : new Response(JSON.stringify({ error: "x" }), { status: 500 });
      }
      return new Response(JSON.stringify({ views: [] }));
    }),
  );
  render(
    <DealBoard
      deals={[]}
      stages={[{ name: "Contract", kind: "open", requires: ["t1"] } as never]}
      canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-15"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Stages/ }));
}

describe("DealBoard stages editor — a failed tracker read", () => {
  it("says the checklists are hidden and kept", async () => {
    open(false);
    expect(await screen.findByText(/Couldn.t load your trackers, so stage checklists are hidden/)).toBeTruthy();
  });
  it("a working read shows the checklist and no notice", async () => {
    open(true);
    expect(await screen.findByText("Budget")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your trackers/)).toBeNull();
  });
});
