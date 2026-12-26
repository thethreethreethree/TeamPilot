// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import TimeOffPage from "../schedule/timeoff/page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
const EMP = "33333333-3333-4333-8333-333333333333";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

/** Cross-exam round 60: only a time-off evaluation with an AI proposal is a paid answer; a verdict alone is free. */
describe("time-off evaluation mark (round 60)", () => {
  it("an auto-approvable verdict (proposal: null, no AI call) is not marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST" && url === "/api/schedule/timeoff/evaluate") {
        return json({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "No shift is left short." }, resolutionsByShift: [], proposal: null });
      }
      if (url.startsWith("/api/schedule/employees")) return json({ employees: [{ id: EMP, name: "Uma", status: "active" }] });
      if (url.startsWith("/api/schedule/timeoff")) return json({ timeOff: [], today: "2026-08-01" });
      return json({});
    }));
    render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Uma" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: EMP } });
    fireEvent.change(screen.getByLabelText("First day off"), { target: { value: "2026-08-21" } });
    fireEvent.change(screen.getByLabelText("Last day off"), { target: { value: "2026-08-21" } });
    fireEvent.click(await screen.findByRole("button", { name: "Evaluate impact" }));
    expect(await screen.findByText("No coverage impact — safe to approve.")).toBeTruthy();
    expect(document.querySelector('[data-unsent="result"]')).toBeNull();
  });
  it("a verdict with an AI proposal is marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST" && url === "/api/schedule/timeoff/evaluate") {
        return json({ verdict: { approvable: false, autoApprovable: false, violations: [], reason: "One shift is short." }, resolutionsByShift: [], proposal: "Ask Lee to cover Friday." });
      }
      if (url.startsWith("/api/schedule/employees")) return json({ employees: [{ id: EMP, name: "Uma", status: "active" }] });
      if (url.startsWith("/api/schedule/timeoff")) return json({ timeOff: [], today: "2026-08-01" });
      return json({});
    }));
    render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Uma" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: EMP } });
    fireEvent.change(screen.getByLabelText("First day off"), { target: { value: "2026-08-21" } });
    fireEvent.change(screen.getByLabelText("Last day off"), { target: { value: "2026-08-21" } });
    fireEvent.click(await screen.findByRole("button", { name: "Evaluate impact" }));
    expect(await screen.findByText("Ask Lee to cover Friday.")).toBeTruthy();
    expect(document.querySelector('[data-unsent="result"]')).not.toBeNull();
  });
});
