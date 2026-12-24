// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { PrivateCallToggle } from "../PrivateCallToggle";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("PrivateCallToggle", () => {
  it("says it couldn't check when the privacy read fails, instead of showing nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<PrivateCallToggle sessionId="s1" />);
    expect(await screen.findByText(/Couldn't check whether this call is private/)).toBeTruthy();
  });

  it("a private call says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, canSet: false, private: true }), { status: 200 })));
    render(<PrivateCallToggle sessionId="s1" />);
    expect(await screen.findByText(/Private call\./)).toBeTruthy();
    expect(screen.queryByText(/Couldn't check/)).toBeNull();
  });

  it("a change refused because the sign-in ended says so, not the route's words (supervisor round 21)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })
        : new Response(JSON.stringify({ available: true, canSet: true, private: true }), { status: 200 })));
    render(<PrivateCallToggle sessionId="s1" />);
    await screen.findByText(/Private call\./);
    const visible = screen.getAllByRole("button").find((b) => /visible/i.test(b.textContent ?? ""))!;
    fireEvent.click(visible);
    expect(await screen.findByText(/Your sign-in has ended\. Sign in again\./)).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
  });

  it("any other refusal keeps the route's words", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ error: "Only the call's rep can change this." }), { status: 403 })
        : new Response(JSON.stringify({ available: true, canSet: true, private: true }), { status: 200 })));
    render(<PrivateCallToggle sessionId="s1" />);
    await screen.findByText(/Private call\./);
    fireEvent.click(screen.getAllByRole("button").find((b) => /visible/i.test(b.textContent ?? ""))!);
    expect(await screen.findByText(/Only the call's rep can change this\./)).toBeTruthy();
  });
});
