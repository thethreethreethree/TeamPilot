// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * Voice practice on the role-play page (0538, D9): offered only when the company's minutes allow it; with voice on, the
 * prospect's reply is spoken; minutes used up mid-practice turn voice off and say why, and the typed turn still lands.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const stub = (voiceState: string, speak: () => Response) => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    calls.push(String(u));
    if (String(u).includes("/settings/voice-practice")) return new Response(JSON.stringify({ state: voiceState }));
    if (String(u).includes("/voice/speak")) return speak();
    if (String(u).includes("/roleplay") && init?.body) return new Response(JSON.stringify({ reply: "Not now." }));
    return new Response(JSON.stringify({}));
  }));
  return calls;
};

describe("roleplay voice", () => {
  it("no voice button when the company's voice practice is off", async () => {
    const calls = stub("off", () => new Response(""));
    render(<RoleplayPage />);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    await waitFor(() => expect(calls.some((c) => c.includes("/settings/voice-practice"))).toBe(true));
    expect(screen.queryByRole("button", { name: /Voice/ })).toBeNull();
  });

  it("with minutes left, voice on speaks the reply; used up mid-practice turns voice off and says why", async () => {
    const calls = stub("ok", () => new Response(JSON.stringify({ error: "This month's voice practice minutes are used up." }), { status: 429 }));
    render(<RoleplayPage />);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    const voice = await screen.findByRole("button", { name: /Voice/ });
    fireEvent.click(voice);
    expect(screen.getByRole("button", { name: "Speak your line" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Not now.")).toBeTruthy(); // the typed turn lands whatever voice does
    expect(await screen.findByText(/minutes are used up/)).toBeTruthy();
    expect(calls.some((c) => c.includes("/voice/speak"))).toBe(true);
    expect(screen.queryByRole("button", { name: /Voice/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Speak your line" })).toBeNull();
  });
});
