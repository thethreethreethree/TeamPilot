// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Strategy page (review 2026-12-14): a failed playbook read says so — never "your team hasn't added a playbook yet". */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children }: { children: React.ReactNode }) => children,
}));

import StrategyPage from "../page";

const stub = (body: Record<string, unknown>) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ methodology: null, product: null, booksGrounded: false, correctLines: [], ...body }) })));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Strategy — the team playbook", () => {
  it("a failed read says it couldn't load, not that the team has none", async () => {
    stub({ methodologyFailed: true, productFailed: true });
    render(<StrategyPage />);
    expect(await screen.findByText(/Couldn.t load your team.s playbook/)).toBeTruthy();
    expect(screen.queryByText(/hasn.t added a custom playbook/)).toBeNull();
    expect(screen.getByText(/Couldn.t load your product knowledge/)).toBeTruthy();
  });
  it("no playbook yet still says so", async () => {
    stub({});
    render(<StrategyPage />);
    expect(await screen.findByText(/hasn.t added a custom playbook/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load/)).toBeNull();
  });
});
