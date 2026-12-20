// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * F17.4 + C-ENAB-17: a manager's test run of a scenario (?scenario=<id>) sends that scenario's id with testRun, so the
 * test run is graded on the scenario's rubric items the same way the rep's attempt will be.
 */
const SC = "11111111-1111-4111-8111-111111111111";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("roleplay test run", () => {
  it("each request of a test run carries testRun and the scenario id", async () => {
    window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?scenario=${SC}`);
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/api/coach/remote/scenarios"))
        return new Response(JSON.stringify({ scenarios: [{ id: SC, title: "Price pushback", persona: "Busy owner", situation: "Wants it cheaper", focus: "Handle a price objection", channel: "phone", pass_score: 70 }] }));
      if (String(u).includes("/roleplay") && init?.body) {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ reply: "Too expensive." }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    await screen.findAllByText("Price pushback");
    // Asked by id (review 2026-12-20), so a scenario older than the newest 200 is still found.
    expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]))).toContain(`/api/coach/remote/scenarios?id=${SC}`);
    expect(screen.queryByRole("button", { name: /Skeptical/ })).toBeNull(); // the scenario's persona is the one tested
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bodies[0]).toMatchObject({ testRun: true, scenarioId: SC }), { timeout: 5000 });
  });
});
