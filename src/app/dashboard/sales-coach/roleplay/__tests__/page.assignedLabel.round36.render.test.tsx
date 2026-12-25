// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor round 36: on an assigned practice whose review got no answer, the sentence says to check Training (a
 * second review is refused as already scored), but the button offered "Review again anyway". The button now agrees.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("an assigned practice whose review got no answer (round 36)", () => {
  it("keeps the End & review label, matching the sentence", async () => {
    window.history.replaceState(null, "", "/dashboard/sales-coach/roleplay?assignment=as1");
    const scenario = { title: "Handle the price objection", persona: "A buyer.", situation: "Budget is tight.", focus: "Hold the price", channel: "phone", pass_score: 70 };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/api/coach/remote/assignments")) return new Response(JSON.stringify({ assignments: [{ id: "as1", scenario }] }));
      if (String(u).includes("/roleplay") && init?.body) {
        const phase = (JSON.parse(String(init.body)) as { phase: string }).phase;
        if (phase === "turn") return new Response(JSON.stringify({ reply: "What does it cost?" }));
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    await screen.findAllByText(scenario.title);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText(/this practice may have been scored/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /End & review/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Review again anyway/ })).toBeNull();
  });
});
