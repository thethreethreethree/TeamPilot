// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * The sign-in code step when the answer is lost (sweep 2026-12-26): the code may have been accepted, and checking it
 * again only lifts the same session again, so the line says that and keeps the code typed, instead of "Couldn't reach
 * the server". A gateway page with no sentence says the same; a refusal with a sentence keeps the route's words.
 */
const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: () => ({}) }));
import VerifyPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
});
const LINE =
  "The server did not answer, so your code may or may not have been accepted; pressing Continue again is safe, with the newest code if this one has changed.";

async function submit(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(answer));
  render(<VerifyPage />);
  fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
}

describe("sign-in code: no answer", () => {
  it("a dropped connection says the code may or may not have been accepted, and keeps it", async () => {
    await submit(async () => { throw new TypeError("Failed to fetch"); });
    expect((await screen.findByRole("alert")).textContent).toBe(LINE);
    expect((screen.getByLabelText("6-digit code") as HTMLInputElement).value).toBe("123456");
    expect((screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("a gateway page with no sentence says the same", async () => {
    await submit(async () => new Response("<html>502</html>", { status: 502 }));
    expect((await screen.findByRole("alert")).textContent).toBe(LINE);
  });

  it("a wrong code keeps the route's words", async () => {
    await submit(async () => new Response(JSON.stringify({ error: "That code didn't match. Check the time on your phone and try the newest code." }), { status: 400 }));
    expect((await screen.findByRole("alert")).textContent).toBe("That code didn't match. Check the time on your phone and try the newest code.");
  });
});
