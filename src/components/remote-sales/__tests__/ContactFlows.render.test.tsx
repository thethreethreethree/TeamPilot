// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ContactFlows } from "../ContactFlows";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const item = (over: Record<string, unknown> = {}) => ({
  enrolmentId: "e1", flowName: "New lead", prospectId: "p1", dealName: "Acme renewal", state: "active", stepIndex: 1, stepCount: 4,
  step: { kind: "call", title: "Follow-up call" }, dueAt: "2026-12-14T15:00:00Z", overdue: false, snoozedUntil: null, ...over,
});
const stub = (body: unknown, ok = true) => {
  const fn = vi.fn(async (_u: string) => ({ ok, json: async () => body }));
  vi.stubGlobal("fetch", fn);
  return fn;
};

describe("ContactFlows (C-ENG-44)", () => {
  it("lists their flows, active first, with the current step as the to-do", async () => {
    const fn = stub({ items: [item({ enrolmentId: "e2", flowName: "Old flow", state: "finished", step: null, dueAt: null }), item()] });
    render(<ContactFlows contactId="c1" />);
    const names = await screen.findAllByText(/New lead|Old flow/);
    expect(names.map((n) => n.textContent)).toEqual(["New lead", "Old flow"]);
    expect(screen.getByText(/To do: Call — Follow-up call/)).toBeTruthy();
    expect(screen.getByText(/step 2 of 4/)).toBeTruthy();
    expect(String(fn.mock.calls[0]![0])).toContain("contactId=c1");
  });
  it("an overdue step reads amber", async () => {
    stub({ items: [item({ overdue: true })] });
    render(<ContactFlows contactId="c1" />);
    expect((await screen.findByText(/overdue since/)).className).toContain("amber");
  });
  it("not in any flow says so; a failed read says it couldn't load", async () => {
    stub({ items: [] });
    render(<ContactFlows contactId="c1" />);
    expect(await screen.findByText(/Not in any flow/)).toBeTruthy();
    cleanup();
    stub({}, false);
    render(<ContactFlows contactId="c1" />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn.t be loaded/);
  });
});
