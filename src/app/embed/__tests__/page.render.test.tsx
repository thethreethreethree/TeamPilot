// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import EmbeddedPlayer from "../page";

/**
 * The player-only embed (2026-12-24 sweep): "Try again" was text with nothing to press, and a recording that would not
 * play said to reload the page, which reloads the outside site the player sits in. Both now have Try again.
 */
const OK = (url: string) => new Response(JSON.stringify({ player: true, audioUrl: url }), { status: 200 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("embedded player", () => {
  it("could not load: Try again asks again as a first open; a second failure says so; one that works plays", async () => {
    window.location.hash = "#tok";
    const bodies: Array<Record<string, unknown>> = [];
    const answers: Array<"drop" | "ok"> = ["drop", "drop", "ok"];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (answers.shift() === "drop") throw new TypeError("Failed to fetch");
      return OK("https://signed.example/a?v=1");
    }));
    const { container } = render(<EmbeddedPlayer />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load the recording/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://signed.example/a?v=1"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(bodies.map((b) => b.refresh)).toEqual([false, false, false]);
  });
  it("would not play twice in two minutes: never says to reload; Try again asks for a fresh recording", async () => {
    window.location.hash = "#tok";
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(b);
      return OK(`https://signed.example/a?v=${bodies.length}`);
    }));
    const { container } = render(<EmbeddedPlayer />);
    await waitFor(() => expect(container.querySelector("audio")).toBeTruthy());
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://signed.example/a?v=2"));
    fireEvent.error(container.querySelector("audio")!);
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(/Couldn.t play the recording/);
    expect(line.textContent).not.toMatch(/reload/i);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://signed.example/a?v=3"));
    expect(bodies.map((b) => b.refresh)).toEqual([false, true, true]);
  });
  it("a refusal is said as the server says it, with nothing to retry", async () => {
    window.location.hash = "#old";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This link has expired." }), { status: 410 })));
    render(<EmbeddedPlayer />);
    expect((await screen.findByRole("alert")).textContent).toBe("This link has expired.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
