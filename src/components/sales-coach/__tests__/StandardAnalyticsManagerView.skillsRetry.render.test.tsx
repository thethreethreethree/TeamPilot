// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * A manager opening a rep whose skills could not be read was told "try again" with nothing to press (sweep
 * 2026-12-26). The line now has a Try again that reads only that rep's skills.
 */
import { StandardAnalyticsManagerView } from "../StandardAnalyticsManagerView";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const team = { isManager: true, members: [{ id: "rep-1", fullName: "Ana Rep", companyRole: "rep", salesCoachRole: "staff" }] };
const skills = { skills: [{ key: "discovery", label: "Discovery", score: 9, breakdown: "9/10" }], sampleSessions: 4 };

describe("a rep's skills that could not be read", () => {
  it("says so with a Try again that reads the skills again", async () => {
    let skillReads = 0;
    let teamReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("/sales-session/team")) { teamReads++; return new Response(JSON.stringify(team)); }
      if (String(u).includes("/sales-session/skills?agentId=rep-1")) {
        return ++skillReads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(skills));
      }
      return new Response("{}", { status: 404 });
    }));
    render(<StandardAnalyticsManagerView fallback={<p>self view</p>} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Ana Rep/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load this rep's skills.");
    expect(screen.queryByText(/Still accumulating/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(skillReads).toBe(2);
    expect(teamReads).toBe(1);
    expect(screen.queryByText("Couldn't load this rep's skills.")).toBeNull();
    expect(screen.getAllByText(/Discovery/).length).toBeGreaterThan(0);
  });

  it("a second failure says it still did not load", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) =>
      String(u).includes("/sales-session/team") ? new Response(JSON.stringify(team)) : new Response("{}", { status: 500 })));
    render(<StandardAnalyticsManagerView fallback={<p>self view</p>} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Ana Rep/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load this rep's skills.");
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });
});
