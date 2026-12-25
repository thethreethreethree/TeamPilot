// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { VoicePracticePanel } from "../VoicePracticePanel";

/** The admin's voice practice minutes (0538, D9): off until set; this month's use beside the limit; a read that fails
 *  says so, never "Off" or zero used; hidden from anyone who can't manage it. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const base = { min: 1, max: 100000, canManage: true };

describe("VoicePracticePanel", () => {
  it("shows this month's use against the limit", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...base, state: "ok", capMinutes: 300, usedMinutes: 42.5 }))));
    render(<VoicePracticePanel />);
    expect((await screen.findByLabelText("Voice practice this month")).textContent).toBe("42.5 of 300 minutes used this month.");
  });
  it("off: Turn on saves the typed minutes", async () => {
    const puts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ capMinutes: 120, state: "saved" }));
      }
      return new Response(JSON.stringify({ ...base, state: "off", capMinutes: null, usedMinutes: 0 }));
    }));
    render(<VoicePracticePanel />);
    expect((await screen.findByLabelText("Voice practice this month")).textContent).toBe("Off.");
    fireEvent.change(screen.getByLabelText("Voice practice minutes a month"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(puts).toEqual([{ minutesPerMonth: 120 }]));
  });
  it("a failed read says it couldn't check", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<VoicePracticePanel />);
    expect(await screen.findByText(/Couldn.t check this month.s voice practice minutes/)).toBeTruthy();
    expect(screen.queryByText("Off.")).toBeNull();
  });
  it("hidden from someone who can't manage it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...base, canManage: false, state: "ok", capMinutes: 10, usedMinutes: 0 }))));
    const { container } = render(<VoicePracticePanel />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
  it("a save that lands but whose re-read fails keeps Saved. on screen and says the figure may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PUT") return new Response(JSON.stringify({ capMinutes: 120, state: "saved" }));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ ...base, state: "off", capMinutes: null, usedMinutes: 0 })) : new Response("{}", { status: 500 });
    }));
    render(<VoicePracticePanel />);
    await screen.findByLabelText("Voice practice this month");
    fireEvent.change(screen.getByLabelText("Voice practice minutes a month"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(screen.getByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t check this month.s voice practice minutes/)).toBeNull();
  });
});
