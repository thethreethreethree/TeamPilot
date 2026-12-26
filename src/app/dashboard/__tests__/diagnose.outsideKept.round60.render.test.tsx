// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: vi.fn() }));
vi.mock("@/lib/data/signals", () => ({ fetchSignals: async () => ({ signals: [], mode: "live-empty" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
Element.prototype.scrollIntoView = vi.fn();
import DiagnosePage from "../diagnose/page";

const KEY = "execos.diagnosis.run.v1";
beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

// Cross-exam round 60: a fresh run never counted as started (its hypothesis and candidates live outside the saved run),
// so the paid outside views were saved nowhere although the page said they were kept.
describe("Diagnose keeps the paid outside views with the run (cross-exam round 60)", () => {
  it("a fresh session saves the outside views, and a reload shows them again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && url === "/api/diagnosis/outside-view") {
        return new Response(JSON.stringify({ readings: [{ framing: "A stranger would call it a single approver.", whatItChallenges: "x", ifTrueThen: "y" }] }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    }));
    const first = render(<DiagnosePage />);
    expect(window.localStorage.getItem(KEY)).toBeNull(); // an empty run does not churn the storage
    fireEvent.click(await screen.findByRole("button", { name: /Outside View/ }));
    fireEvent.change(screen.getByLabelText("What do you currently think is going on?"), { target: { value: "Reviews keep slipping because one person signs off." } });
    fireEvent.click(await screen.findByRole("button", { name: "Generate outside views" }));
    expect(await screen.findByText("A stranger would call it a single approver.")).toBeTruthy();
    await waitFor(() => expect(window.localStorage.getItem(KEY)).not.toBeNull());
    const kept = JSON.parse(window.localStorage.getItem(KEY)!) as { run: { outsideViews: { framing: string }[] } };
    expect(kept.run.outsideViews.map((v) => v.framing)).toEqual(["A stranger would call it a single approver."]);
    // Kept, so nothing holds the update for it.
    expect(document.querySelector('[data-unsent="result"]')).toBeNull();

    first.unmount();
    render(<DiagnosePage />);
    expect(await screen.findByText(/Restored from local save/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Outside View/ }));
    expect(await screen.findByText("A stranger would call it a single approver.")).toBeTruthy();
  });

  it("Reset run clears the kept outside views and does not write them back", async () => {
    window.localStorage.setItem(KEY, JSON.stringify({
      run: { id: "run-local", startedAt: "demo-start", situation: "", retrospective: [], outsideViews: [{ framing: "Kept view.", whatItChallenges: "x", ifTrueThen: "y" }], problemHypothesis: null, gate: null, candidates: [] },
      savedAt: new Date().toISOString(),
    }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(<DiagnosePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset run" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("a closed run is not written back after the loop clears it", async () => {
    const chosen = { action: "Add a second approver", reasoning: "r", expectedOutcome: "e", predictedRipples: [] };
    window.localStorage.setItem(KEY, JSON.stringify({
      run: { id: "run-local", startedAt: "demo-start", situation: "", retrospective: [], outsideViews: [], problemHypothesis: null, gate: null, candidates: [], chosen, resolutionId: "res-1" },
      savedAt: "2026-01-01T00:00:00.000Z",
    }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(<DiagnosePage />);
    await screen.findByText(/Restored from local save/);
    await new Promise((r) => setTimeout(r, 30));
    // Restoring a closed run does not save it again (savedAt untouched).
    expect(JSON.parse(window.localStorage.getItem(KEY)!).savedAt).toBe("2026-01-01T00:00:00.000Z");
  });
});
