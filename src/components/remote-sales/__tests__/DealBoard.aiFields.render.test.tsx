// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/**
 * The Board with AI fields (0470; C-AI-09). Pinned: one column per field, a person's value plainly and the AI's in
 * italics; filtering by a field and a value keeps exactly the matching deals; a failed read says so and the board still
 * shows; no fields, no column and no filter.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = "2026-12-13";
const deal = (o: Record<string, unknown>) => ({ id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null, ...o });
const deals = [deal({ id: "a", name: "Alpha" }), deal({ id: "b", name: "Beta" }), deal({ id: "c", name: "Gamma" })];
const board = { available: true, fields: [{ id: "budget", name: "Budget approved", question: "Has budget been approved?", type: "yes_no" }], cells: {
  a: { budget: { word: "Yes", key: "yes", fromAi: false, validated: true } },
  b: { budget: { word: "No", key: "no", fromAi: true, validated: false } },
} };
const stub = (ai: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("/ai-fields/board") ? new Response(JSON.stringify(ai), { status }) : new Response(JSON.stringify({ views: [] })))));
const names = () => within(screen.getByRole("table")).getAllByRole("button").map((b) => b.textContent);

describe("DealBoard AI fields", () => {
  it("a column per field; a person's value plain, the AI's in italics; the filter keeps the matching deals", async () => {
    stub(board);
    render(<DealBoard deals={deals} stages={[]} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T} />);
    expect(await screen.findByRole("columnheader", { name: "Budget approved" })).toBeTruthy();
    expect(screen.getByText("Yes ✓").className).not.toMatch(/italic/);
    expect(screen.getByText("No").className).toMatch(/italic/);
    fireEvent.change(screen.getByLabelText("AI field"), { target: { value: "budget" } });
    expect(names()).toEqual(["Alpha", "Beta"]);
    fireEvent.change(screen.getByLabelText("AI field value"), { target: { value: "no" } });
    expect(names()).toEqual(["Beta"]);
    fireEvent.change(screen.getByLabelText("AI field value"), { target: { value: "(none)" } });
    expect(names()).toEqual(["Gamma"]);
  });
  it("a failed read says so and the board still shows; no fields means no column or filter", async () => {
    stub({ error: "x" }, 500);
    render(<DealBoard deals={deals} stages={[]} canEditStages={false} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today={T} />);
    expect(await screen.findByText(/Couldn.t load the AI fields; the board is shown without them/)).toBeTruthy();
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(screen.queryByLabelText("AI field")).toBeNull();
  });
});
