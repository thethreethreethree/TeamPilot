// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
// jsdom has no scrollTo on elements; the page scrolls the chat to the newest line.
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * C-ENAB-19 (Gong AI Trainer difficulty levels): the rep picks how hard the prospect is, every turn carries it, and after
 * a review "Try it harder" starts the same practice one level up. Normal is the default.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("roleplay difficulty", () => {
  it("Hard is sent with each turn; after a review Try it harder steps Easy up to Normal", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/roleplay") && init?.body) {
        const b = JSON.parse(String(init.body)) as Record<string, unknown>;
        bodies.push(b);
        return new Response(JSON.stringify(b.phase === "review" ? { review: { summary: "Fine.", whatWorked: [], toImprove: [], correctLine: null } } : { reply: "Not now." }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    expect(screen.getByRole("radio", { name: /Normal/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: /Skeptical/ })).toBeTruthy(); // a plain practice still offers the persona cards
    fireEvent.click(screen.getByRole("radio", { name: /Hard/ }));
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    expect(screen.getByText(/· Hard/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Not now.", {}, { timeout: 5000 });
    expect(bodies[0]).toMatchObject({ phase: "turn", difficulty: "advanced" });
    // At Hard there is no harder level to offer.
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    await screen.findByRole("button", { name: /Practice again/ }, { timeout: 5000 });
    expect(screen.queryByRole("button", { name: /Try it harder/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Practice again/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Easy/ }));
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ phase: "turn", difficulty: "easy" }), { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Try it harder/ }, { timeout: 5000 }));
    expect(screen.getByText(/· Normal/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Again" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ phase: "turn", difficulty: "intermediate" }), { timeout: 5000 });
  });
});
