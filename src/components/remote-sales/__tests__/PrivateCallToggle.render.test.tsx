// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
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
});
