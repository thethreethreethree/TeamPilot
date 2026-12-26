// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Sign-in codes when a write's answer is lost (sweep 2026-12-26): each write is safe to repeat (setup removes any
 * unconfirmed setup first, a code checked again changes nothing more, a removed authenticator removes nothing), so the
 * line says it may or may not have happened and leaves the button to press again, never "Couldn't reach the server".
 */
import { TwoFactorPanel } from "../TwoFactorPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const FACTORS = [{ id: "f1", name: "Phone", status: "verified" }];

function serve(write: (method: string, url: string) => Promise<Response>, factors = FACTORS) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") return write(init.method, String(u));
    return new Response(JSON.stringify({ factors }));
  }));
}

describe("Sign-in codes: no answer", () => {
  it("starting setup says it may or may not have started, and the button is there to press again", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, []);
    render(<TwoFactorPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on sign-in codes" }));
    const note = await screen.findByRole("status");
    expect(note.textContent).toBe("The server did not answer, so setup may or may not have started. Pressing it again is safe.");
    expect((screen.getByRole("button", { name: "Turn on sign-in codes" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("confirming a code keeps the code and the setup open, and says confirming again is safe", async () => {
    serve(async (_m, u) =>
      u.endsWith("/verify") ? new Response("<html>504</html>", { status: 504 }) : new Response(JSON.stringify({ factorId: "f9", qr: "data:image/png;base64,AA", secret: "ABC" })),
    [],
    );
    render(<TwoFactorPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on sign-in codes" }));
    fireEvent.change(await screen.findByLabelText("2. Type the 6-digit code it shows."), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, so the code may or may not have been accepted. Confirming again is safe, with the newest code if this one has changed.",
    );
    expect((screen.getByLabelText("2. Type the 6-digit code it shows.") as HTMLInputElement).value).toBe("123456");
  });

  it("removing one says it may or may not have been removed", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<TwoFactorPanel />);
    await screen.findByText("Phone");
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    expect((await screen.findByRole("status")).textContent).toBe("The server did not answer, so the authenticator may or may not have been removed. Removing it again is safe.");
  });

  it("a refusal with its own sentence still says the route's words", async () => {
    serve(async () => new Response(JSON.stringify({ error: "That code didn't match. Check the time on your phone and try the newest code." }), { status: 400 }), []);
    render(<TwoFactorPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on sign-in codes" }));
    expect((await screen.findByRole("status")).textContent).toBe("That code didn't match. Check the time on your phone and try the newest code.");
  });
});

describe("Sign-in codes: an answer cut off after success (sweep 2026-12-26)", () => {
  it("a 200 whose body was cut off is not a refusal: setup may or may not have started", async () => {
    serve(async () => new Response("{\"factorId\":", { status: 200 }), []);
    render(<TwoFactorPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on sign-in codes" }));
    expect((await screen.findByRole("status")).textContent).toBe("The server did not answer, so setup may or may not have started. Pressing it again is safe.");
  });
});
