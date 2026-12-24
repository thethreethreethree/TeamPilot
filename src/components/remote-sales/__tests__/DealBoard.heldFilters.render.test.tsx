// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 10 (2026-12-24): a filter on data that failed to load is held, not applied. These hold the other
 * half: a filter on data that did load still applies when the other read failed, and an AI-field read that fails
 * after an edit drops the earlier fields instead of leaving a filter that reads as applied while the board ignores it.
 */
vi.mock("@/components/remote-sales/AiFieldsEditor", () => ({
  AiFieldsEditor: ({ onSaved }: { onSaved: () => void }) => <button type="button" onClick={onSaved}>Editor saved</button>,
}));
import { DealBoard } from "../DealBoard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const bad = () => new Response(JSON.stringify({ error: "x" }), { status: 500 });
const alpha = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const beta = { ...alpha, id: "b", name: "Beta" };
const props = { deals: [alpha, beta], stages: [], canEditStages: true, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-24" };
const fields = { fields: [{ id: "f1", name: "Budget", question: "Budget?", type: "yes_no" }], cells: { a: { f1: { word: "Yes", key: "yes", fromAi: true, validated: false } } } };

describe("DealBoard: only the filter on what failed is held", () => {
  // A saved view holding both filters: only the one on what failed is held.
  const both = { name: "Both", filters: { status: "open", tracker: "t1", aiField: { id: "f1", value: "(set)" } } };

  it("a tracker filter still applies when only the AI fields failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("ai-fields")) return bad();
      if (url.includes("/prospects/mentions")) return ok({ heard: { a: ["t1"] }, names: { t1: "Pricing" } });
      if (url.includes("deal-views")) return ok({ views: [both] });
      return ok({});
    }));
    render(<DealBoard {...props} />);
    await screen.findByText(/Couldn.t load the AI fields/);
    await screen.findByRole("option", { name: "Heard: Pricing" });
    fireEvent.click(await screen.findByRole("button", { name: "Both" }));
    await vi.waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByRole("option", { name: "(not applied: the AI fields did not load)" })).toBeTruthy();
  });

  it("an AI-field filter still applies when only the trackers failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("ai-fields")) return ok(fields);
      if (url.includes("/prospects/mentions")) return bad();
      if (url.includes("deal-views")) return ok({ views: [both] });
      return ok({});
    }));
    render(<DealBoard {...props} />);
    await screen.findByText(/Couldn.t load which trackers were heard/);
    await screen.findByRole("option", { name: "Budget" });
    fireEvent.click(await screen.findByRole("button", { name: "Both" }));
    await vi.waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByRole("option", { name: "(not applied: the trackers did not load)" })).toBeTruthy();
  });

  it("an AI-field read that fails after an edit drops the earlier fields, so its filter says it is not applied", async () => {
    let aiReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("ai-fields")) { aiReads += 1; return aiReads === 1 ? ok(fields) : bad(); }
      return ok({ views: [], heard: {}, names: {} });
    }));
    render(<DealBoard {...props} />);
    await screen.findByRole("option", { name: "Budget" });
    fireEvent.change(screen.getByRole("combobox", { name: "AI field" }), { target: { value: "f1" } });
    await vi.waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "AI fields" }));
    fireEvent.click(await screen.findByRole("button", { name: "Editor saved" }));
    await screen.findByText(/Couldn.t load the AI fields/);
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByRole("option", { name: "(not applied: the AI fields did not load)" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Budget" })).toBeNull();
  });
});
