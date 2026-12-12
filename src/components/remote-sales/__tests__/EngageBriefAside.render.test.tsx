// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { EngageBriefAside } from "../EngageBriefAside";

/** C-ENG-17: the deal brief beside the draft — read only; none, stale and failed are said; a next step adds to the email. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const brief = { standing: "Waiting on the security review.", happened: [], risks: [{ text: "Price is above budget", cites: [] }], next: [{ text: "Send the security pack", cites: [] }] };
const serve = (status: number, body: unknown) => {
  const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("EngageBriefAside", () => {
  it("reads the stored brief (GET only) and a next step goes to the email", async () => {
    const f = serve(200, { available: true, brief, stale: false, createdAt: "2026-12-12T00:00:00Z" });
    const onUse = vi.fn();
    render(<EngageBriefAside prospectId="p1" dealName="Acme" onUse={onUse} />);
    expect(await screen.findByText("Send the security pack")).toBeTruthy();
    expect(screen.getByText("Waiting on the security review.")).toBeTruthy();
    expect(screen.getByText("Price is above budget")).toBeTruthy();
    expect(f.mock.calls[0]![0]).toBe("/api/coach/remote/prospects/p1/brief");
    expect(f.mock.calls[0]![1]?.method).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Add to the email: Send the security pack" }));
    expect(onUse).toHaveBeenCalledWith("Send the security pack");
    expect(screen.queryByRole("button", { name: /Add to the email: Price/ })).toBeNull();
  });
  it("a stale brief says so", async () => {
    serve(200, { available: true, brief, stale: true, createdAt: null });
    render(<EngageBriefAside prospectId="p1" dealName="Acme" />);
    expect(await screen.findByText(/Written before the deal.s newest call/)).toBeTruthy();
  });
  it("no brief and a failed read are said, not shown as empty", async () => {
    serve(200, { available: true, brief: null });
    render(<EngageBriefAside prospectId="p1" dealName="Acme" />);
    expect(await screen.findByText(/No brief on/)).toBeTruthy();
    cleanup();
    serve(500, {});
    render(<EngageBriefAside prospectId="p1" dealName="Acme" />);
    expect(await screen.findByText(/Couldn.t read this deal.s brief/)).toBeTruthy();
  });
});
