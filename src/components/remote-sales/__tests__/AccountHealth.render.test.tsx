// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { AccountBrief, DealBrief } from "../DealBrief";

/** Account health on the account brief (Gong gap C-ACCT-06): the verdict, why, and each signal's lines. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const cite = { sessionId: "s1", seq: 4, atMs: 65_000 };
const serve = (brief: Record<string, unknown>, stale = false) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, brief, createdAt: "2026-12-12T10:00:00Z", stale }))));
const base = { standing: "Evaluating vendors.", happened: [{ text: "Wants SSO.", cites: [cite] }], risks: [], next: [] };

describe("AccountBrief — health", () => {
  it("two kinds of risk read At risk, with the rule and each signal linking its line", async () => {
    serve({ ...base, signals: [
      { kind: "competitor", direction: "risk", text: "Acme is in the running.", cites: [cite] },
      { kind: "budget", direction: "risk", text: "Budget was cut.", cites: [cite] },
      { kind: "champion", direction: "positive", text: "The VP backs us.", cites: [cite] },
    ] });
    render(<AccountBrief accountId="a1" />);
    const h = await screen.findByLabelText("Account health");
    expect(within(h).getByText("At risk")).toBeTruthy();
    expect(h.textContent).toContain("Risks in competitor, budget");
    expect(h.textContent).toContain("1 positive");
    expect(within(h).getAllByRole("link", { name: "[1:05]" })).toHaveLength(3);
  });
  it("no signal reads 'Not enough to tell' — never Healthy", async () => {
    serve({ ...base, signals: [] });
    render(<AccountBrief accountId="a1" />);
    const h = await screen.findByLabelText("Account health");
    expect(within(h).getByText("Not enough to tell")).toBeTruthy();
    expect(within(h).queryByText("Healthy")).toBeNull();
  });
  it("a brief written before health existed says so and offers a fresh one", async () => {
    serve(base, true);
    render(<AccountBrief accountId="a1" />);
    expect(await screen.findByText(/Health isn.t assessed on this brief/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Write a fresh brief/ })).toBeTruthy();
  });
  it("the deal brief shows no health block", async () => {
    serve({ ...base, signals: [{ kind: "budget", direction: "risk", text: "x", cites: [cite] }] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    await screen.findByText("Wants SSO.");
    expect(screen.queryByLabelText("Account health")).toBeNull();
  });
});
