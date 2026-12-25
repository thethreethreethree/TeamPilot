// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import SharedCallPage from "../page";

/**
 * The customer's shared-call page (2026-12-15): the recording is signed for ten minutes, so one left open longer
 * fails on play. It asks once for a fresh recording (marked as a refresh, not a new open) and keeps the lines.
 */
const CALL = {
  call: { label: "Acme intro", startedAt: "2026-12-10T15:00:00Z" },
  clip: null,
  audioUrl: "https://signed.example/a?v=1",
  lines: [{ speaker: "rep", text: "Thanks for joining.", atMs: 0 }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("shared call page", () => {
  it("a dead recording is re-signed once, as a refresh, and the lines stay", async () => {
    window.location.hash = "#tok123";
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) => {
        const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(b);
        return new Response(JSON.stringify(b.refresh ? { ...CALL, audioUrl: "https://signed.example/a?v=2" } : CALL), { status: 200 });
      }),
    );
    render(<SharedCallPage />);
    const audio = (await screen.findByLabelText("Call recording")) as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe("https://signed.example/a?v=1");

    fireEvent.error(audio);
    await waitFor(() => expect(screen.getByLabelText("Call recording").getAttribute("src")).toBe("https://signed.example/a?v=2"));
    expect(bodies).toEqual([
      { token: "tok123", expect: "link" },
      { token: "tok123", expect: "link", refresh: true },
    ]);
    expect(screen.getByText("Thanks for joining.")).toBeTruthy();

    // A second failure inside two minutes doesn't loop: it says so, and the lines are still there.
    fireEvent.error(screen.getByLabelText("Call recording"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't play the recording/);
    expect(bodies).toHaveLength(2);
    expect(screen.getByText("Thanks for joining.")).toBeTruthy();
  });

  it("a gone link says so", async () => {
    window.location.hash = "#old";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This link has expired." }), { status: 410 })));
    render(<SharedCallPage />);
    expect((await screen.findByRole("alert")).textContent).toBe("This link has expired.");
  });

  it("never says to reload: a recording that failed again has Try again, which asks for a fresh one (2026-12-24 sweep)", async () => {
    window.location.hash = "#tok123";
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
      n += 1;
      return new Response(JSON.stringify(b.refresh ? { ...CALL, audioUrl: `https://signed.example/a?v=${n}` } : CALL), { status: 200 });
    }));
    render(<SharedCallPage />);
    fireEvent.error((await screen.findByLabelText("Call recording")) as HTMLAudioElement);
    await waitFor(() => expect(screen.getByLabelText("Call recording").getAttribute("src")).toBe("https://signed.example/a?v=2"));
    fireEvent.error(screen.getByLabelText("Call recording"));
    const line = await screen.findByRole("alert");
    expect(line.textContent).not.toMatch(/reload/i);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByLabelText("Call recording").getAttribute("src")).toBe("https://signed.example/a?v=3"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("a link that could not be reached has Try again; a second failure says so, and one that works opens the call", async () => {
    window.location.hash = "#tok123";
    const answers: Array<"drop" | "ok"> = ["drop", "drop", "ok"];
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (answers.shift() === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(CALL), { status: 200 });
    }));
    render(<SharedCallPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t open the link/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Thanks for joining.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
