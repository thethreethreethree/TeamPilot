// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { AssignedPractice } from "../AssignedPractice";

/**
 * "Assigned to you" (Remote Sales → Training). Pinned 2026-11-23: lists assignments with their state; nothing assigned →
 * no panel; a failed read SAYS so — it used to hide the panel exactly like "nothing assigned", overdue practice included.
 */
const fetchMock = vi.fn();
const ITEM = { id: "a1", dueAt: "2026-11-20T00:00:00Z", state: "overdue", best: null, assignedByName: "Max", scenario: { title: "Price pushback", channel: "phone", difficulty: "intermediate", pass_score: 70 } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("assigned practice", () => {
  it("lists what is assigned, overdue included", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ available: true, assignments: [ITEM] }) });
    render(<AssignedPractice />);
    expect(await screen.findByText("Price pushback")).toBeTruthy();
    expect(screen.getByText(/overdue/i)).toBeTruthy();
  });

  it("nothing assigned → no panel", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ available: true, assignments: [] }) });
    const { container } = render(<AssignedPractice />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });

  it("a failed read says so — never hidden like 'nothing assigned'", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    render(<AssignedPractice />);
    expect(await screen.findByText(/couldn.t load the practice assigned to you/i)).toBeTruthy();
  });
  it("C-ENAB-25: a passed scenario shows under Certified with its level, score, pass mark and date; none passed shows no Certified", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ available: true, assignments: [
      { ...ITEM, id: "a2", state: "passed", best: 82, scenario: { ...ITEM.scenario, title: "Budget talk", difficulty: "advanced" }, attempts: [{ score: 82, passed: true, createdAt: "2026-12-03T10:00:00Z" }] },
      ITEM,
    ] }) });
    render(<AssignedPractice />);
    const box = await screen.findByLabelText("Certified");
    expect(box.textContent).toContain("Budget talk");
    expect(box.textContent).toContain("Hard · 82/100 (pass 70)");
    cleanup();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ available: true, assignments: [ITEM] }) });
    render(<AssignedPractice />);
    await screen.findByText("Price pushback");
    expect(screen.queryByLabelText("Certified")).toBeNull();
  });
  it("A10: the rep sees the item grades their manager sees on their latest graded attempt, collapsed", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ available: true, assignments: [{ ...ITEM, attempts: [{ score: 60, passed: false, createdAt: "2026-12-18T10:00:00Z", criteria: [{ id: "a", label: "Opening", grade: "hit" }, { id: "b", label: "Close", grade: "missed" }] }] }] }),
    });
    render(<AssignedPractice />);
    expect(await screen.findByText("Items: 1 of 2 hit")).toBeTruthy();
    expect(screen.getByText("Items: 1 of 2 hit").closest("details")!.open).toBe(false);
  });
});
