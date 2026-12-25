// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 29, the After Pitch rule on the Sales Coach home: when a start got no answer, or its answer was cut
 * off, the session may exist, yet the button came back on under "Check your sessions" with nothing to click. The start
 * button now stays off and the line links to the sessions list; a refusal lets the rep start again.
 */
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, isExpert: false, loaded: true }),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

import SalesCoachHome from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.push.mockReset();
});

function serve(start: () => Promise<Response>) {
  const calls = { starts: 0 };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })),
  );
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/coach/sales-session" && init?.method === "POST") { calls.starts += 1; return start(); }
    if (url.includes("/macro-mode")) return new Response(JSON.stringify({ enabled: false }));
    return new Response("{}");
  }));
  return calls;
}

const startButtons = () => screen.getAllByRole("button", { name: /Start session/ }) as HTMLButtonElement[];

describe("Sales Coach home: a start that may have gone through", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch")), /the session may have started/],
    ["an answer cut off", () => Promise.resolve(new Response('{"session":{"id":"', { status: 201 })), /The session started, but the answer was cut off/],
  ] as const)("%s keeps the start off and links to the sessions list", async (_name, start, line) => {
    const calls = serve(start);
    render(<SalesCoachHome />);
    fireEvent.click(startButtons()[0]!);
    await screen.findAllByText(line);
    const links = screen.getAllByRole("link", { name: "Open your sessions" });
    expect(links.every((a) => a.getAttribute("href") === "/dashboard/sales-coach/sessions")).toBe(true);
    await waitFor(() => expect(startButtons().every((b) => b.disabled)).toBe(true));
    fireEvent.click(startButtons()[0]!);
    expect(calls.starts).toBe(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("with the capture form open, its Start is held too (cross-exam round 30, M20)", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<SalesCoachHome />);
    fireEvent.click(await screen.findByRole("button", { name: /Start Next Pitch Session/ }));
    await waitFor(() => expect(startButtons().length).toBeGreaterThan(1));
    fireEvent.click(startButtons()[0]!);
    await screen.findAllByText(/the session may have started/);
    await waitFor(() => expect(startButtons().every((b) => b.disabled)).toBe(true));
    expect(calls.starts).toBe(1);
  });

  it("a refusal says why and lets the rep start again", async () => {
    const calls = serve(() => Promise.resolve(new Response(JSON.stringify({ error: "Sales Coach is not on for your company." }), { status: 403 })));
    render(<SalesCoachHome />);
    fireEvent.click(startButtons()[0]!);
    await screen.findAllByText("Sales Coach is not on for your company.");
    expect(screen.queryByRole("link", { name: "Open your sessions" })).toBeNull();
    await waitFor(() => expect(startButtons()[0]!.disabled).toBe(false));
    fireEvent.click(startButtons()[0]!);
    await waitFor(() => expect(calls.starts).toBe(2));
  });
});
