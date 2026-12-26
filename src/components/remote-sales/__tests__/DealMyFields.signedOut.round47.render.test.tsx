// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Review round 47: a signed-out read of My fields said "Couldn't load your own fields." with only a Try again, which
 * cannot work while signed out. It now names the sign-out in the one sentence other panels use, and the line offers
 * Sign in (in a new tab) beside Try again, which loads the panel once signed in there.
 */
import { DealMyFields } from "../DealMyFields";
import { SIGNED_OUT } from "@/lib/http/signedOut";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("My fields: a read refused for the sign-in", () => {
  it("names the sign-out and offers Sign in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })));
    render(<DealMyFields dealId="d1" />);
    const line = await screen.findByText(new RegExp(`Couldn't load your own fields\\. ${SIGNED_OUT.replace(/\./g, "\\.")}`));
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
  it("any other failed read keeps its own line and Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "boom" }), { status: 500 })));
    render(<DealMyFields dealId="d1" />);
    expect(await screen.findByText("Couldn't load your own fields.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });
});
