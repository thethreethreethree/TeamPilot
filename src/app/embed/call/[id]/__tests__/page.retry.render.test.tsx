// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import EmbeddedCall from "../page";

/** An embedded call that could not be reached offers a Try again that reads the call again in place (sweep 2026-12-26). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const call = { call: { label: "Acme intro", startedAt: "2026-12-01T10:00:00Z" }, audioUrl: null, lines: [], openUrl: "/x" };
const params = () => Promise.resolve({ id: "c1" });

describe("the embedded call page", () => {
  it("no answer: says so with Try again and the open link; Try again shows the call", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (++reads === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(call));
    }));
    await act(async () => { render(<EmbeddedCall params={params()} />); });
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't open the call.");
    expect(screen.getByRole("link", { name: "Open this call in EloState" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(reads).toBe(2);
    expect(screen.getByText("Acme intro")).toBeTruthy();
  });

  it("a second failure says it still did not load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await act(async () => { render(<EmbeddedCall params={params()} />); });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });

  it("a refusal keeps its own sentence and offers no Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This call isn't shared with you." }), { status: 403 })));
    await act(async () => { render(<EmbeddedCall params={params()} />); });
    await settle();
    expect(screen.getByText("This call isn't shared with you.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });
});
