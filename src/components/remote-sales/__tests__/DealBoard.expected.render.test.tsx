// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealBoard } from "../DealBoard";
import { resetDealOddsCache } from "../DealOdds";

/** C-DEAL-55: Highest expected value reads the team's odds and orders by amount × odds; too few closed deals is said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetDealOddsCache();
});
const deal = (o: Record<string, unknown>) => ({ id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: "2026-12-30", nextCallDate: "2026-12-20", lastCallAt: "2026-12-12T10:00:00Z", createdAt: "2026-12-01T00:00:00Z", nextTodo: { due: "2026-12-20" }, ...o });
const base = { stages: [], canEditStages: false, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-13" };
const stub = (table: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("deal-odds") ? { table } : { views: [] }))));
const order = () => screen.getAllByText(/^(Alpha|Beta|Gamma)$/).map((e) => e.textContent);

describe("DealBoard expected value", () => {
  it("orders by amount × odds once the table is read, a deal with no amount last, and says how", async () => {
    const level = { won: 8, lost: 2 };
    stub({ closed: 20, byLevel: { ok: level, watch: level, at_risk: level } });
    render(<DealBoard {...base} deals={[deal({ id: "a", name: "Alpha", amount: null }), deal({ id: "b", name: "Beta", amount: 100 }), deal({ id: "c", name: "Gamma", amount: 900 })]} />);
    await screen.findByText("Alpha");
    fireEvent.change(screen.getByLabelText("Sort deals"), { target: { value: "expected" } });
    await waitFor(() => expect(order()).toEqual(["Gamma", "Beta", "Alpha"]));
    expect(screen.getByText(/each deal.s amount × how often your closed deals at its warning level were won/)).toBeTruthy();
  });
  it("too few closed deals: says so and keeps the list order", async () => {
    stub({ closed: 3, byLevel: { ok: { won: 2, lost: 1 }, watch: { won: 0, lost: 0 }, at_risk: { won: 0, lost: 0 } } });
    render(<DealBoard {...base} deals={[deal({ id: "a", name: "Alpha", amount: 5 }), deal({ id: "c", name: "Gamma", amount: 900 })]} />);
    await screen.findByText("Alpha");
    fireEvent.change(screen.getByLabelText("Sort deals"), { target: { value: "expected" } });
    expect(await screen.findByText(/needs 10 closed deals on the nightly record \(3 so far\)/)).toBeTruthy();
    expect(order()).toEqual(["Alpha", "Gamma"]);
  });
});
