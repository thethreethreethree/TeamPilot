// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

import { RepGoalPanel } from "../RepGoalPanel";

/**
 * A manager's per-rep daily sales goal (door). Pinned 2026-11-23: when a rep's current goal fails to load, saving is
 * OFF — the fields would show blank, and saving with $-per-sale left blank clears the rep's saved value. A failed team
 * read says so instead of an empty list.
 */
const fetchMock = vi.fn();
const respond = (goal: unknown, team: unknown = { members: [{ id: "rep-1", full_name: "Pat Rep" }] }) =>
  fetchMock.mockImplementation(async (url: string) => {
    if (String(url).includes("/team")) return team === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => team };
    if (String(url).includes("rep-goal")) return goal === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => goal };
    return { ok: true, json: async () => ({}) };
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

const pickRep = async () => {
  await screen.findByRole("option", { name: "Pat Rep" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "rep-1" } });
};
const saveBtn = () => screen.getByRole("button", { name: /save goal/i }) as HTMLButtonElement;

describe("rep goal", () => {
  it("loads the rep's saved goal and $-per-sale", async () => {
    respond({ salesGoal: 3, saleValueCents: 18500 });
    render(<RepGoalPanel />);
    await pickRep();
    expect(await screen.findByDisplayValue("3")).toBeTruthy();
    expect(screen.getByDisplayValue("185")).toBeTruthy();
    expect(saveBtn().disabled).toBe(false);
  });

  it("a failed goal read turns saving off and says why", async () => {
    respond("FAIL");
    render(<RepGoalPanel />);
    await pickRep();
    expect(await screen.findByText(/couldn.t load this rep.s goal/i)).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
  });

  it("a failed team read says so", async () => {
    respond({ salesGoal: null, saleValueCents: null }, "FAIL");
    render(<RepGoalPanel />);
    expect(await screen.findByRole("option", { name: /couldn.t load the team/i })).toBeTruthy();
  });
});

describe("switching reps mid-load (review 2026-12-14)", () => {
  it("the first rep's late goal does not fill the form for the second, so Save cannot write it onto them", async () => {
    const held: Array<{ url: string; release: (goal: unknown) => void }> = [];
    fetchMock.mockImplementation((url: string) => {
      if (String(url).includes("/team")) {
        return Promise.resolve({ ok: true, json: async () => ({ members: [{ id: "rep-1", full_name: "Pat Rep" }, { id: "rep-2", full_name: "Sam Rep" }] }) });
      }
      return new Promise((resolve) => held.push({ url: String(url), release: (goal) => resolve({ ok: true, json: async () => goal }) }));
    });
    render(<RepGoalPanel />);
    await screen.findByRole("option", { name: "Sam Rep" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "rep-1" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "rep-2" } });
    expect(held.length).toBe(2);
    expect(held[1]!.url).toContain("rep-2");
    held[1]!.release({ salesGoal: 2, saleValueCents: 5000 });
    expect(await screen.findByDisplayValue("2")).toBeTruthy();
    held[0]!.release({ salesGoal: 9, saleValueCents: 99900 });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByDisplayValue("9")).toBeNull();
    expect(screen.getByDisplayValue("2")).toBeTruthy();
    expect(screen.getByDisplayValue("50")).toBeTruthy();
  });
});
