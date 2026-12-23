// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const route = vi.hoisted(() => ({ path: "/dashboard/remote-sales/recordings", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => route.path, useRouter: () => ({ push: route.push, replace: vi.fn() }) }));
import { RemoteMacroToggle, pageAfterSwitch } from "../RemoteMacroToggle";

/**
 * Remote Sales → the Coaching / Action switch (0303's column; renamed by the 2026-12-13 revision: Action = Macro Mode
 * on). Pinned 2026-11-23: it reflects the saved setting; turning it on shows the
 * server's answer; a failed save flips it BACK and says why (never left showing a state that wasn't saved); a failed
 * read falls back to off — the full module — so the switch can never become a one-way door.
 */
const fetchMock = vi.fn();
// "On" = Action pressed (the stored Macro Mode flag); clicking flips to the other mode.
const action = () => screen.getByRole("button", { name: /action/i });
const coaching = () => screen.getByRole("button", { name: /coaching/i });
const sw = () => ({
  getAttribute: (_: string) => action().getAttribute("aria-pressed"),
  hasAttribute: (a: string) => action().hasAttribute(a),
});
const flip = () => fireEvent.click(action().getAttribute("aria-pressed") === "true" ? coaching() : action());

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("Coaching / Action switch", () => {
  it("reflects the saved setting", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ enabled: true }) });
    render(<RemoteMacroToggle />);
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("true"));
  });

  it("turning it on saves it and shows what the server holds", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ enabled: false }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ enabled: true }) });
    render(<RemoteMacroToggle />);
    await waitFor(() => expect(sw().hasAttribute("disabled")).toBe(false));
    flip();
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("true"));
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1].body))).toEqual({ enabled: true });
  });

  it("a failed save flips it back and says why", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ enabled: false }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Macro Mode could not be saved to your profile." }) });
    render(<RemoteMacroToggle />);
    await waitFor(() => expect(sw().hasAttribute("disabled")).toBe(false));
    flip();
    expect(await screen.findByText(/could not be saved to your profile/i)).toBeTruthy();
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });

  it("a failed read falls back to off (the full module), still switchable", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    render(<RemoteMacroToggle />);
    await waitFor(() => expect(sw().hasAttribute("disabled")).toBe(false));
    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(coaching().getAttribute("aria-pressed")).toBe("true");
  });

  it("a failed read says the shown mode is a fallback, not the saved choice (audit 2026-12-15)", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ enabled: true }) });
    render(<RemoteMacroToggle compact />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't load your saved mode, so Coaching is shown. Pick a mode to set it.");
    expect(coaching().getAttribute("aria-pressed")).toBe("true");
  });

  it("a network failure on the read says the same, and picking a mode clears it", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ enabled: true }) });
    render(<RemoteMacroToggle compact />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't load your saved mode/);
    fireEvent.click(action());
    await waitFor(() => expect(action().getAttribute("aria-pressed")).toBe("true"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("in the header, a failed switch is shown, not only announced, in the rep's words (review 2026-12-15)", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ enabled: false }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    render(<RemoteMacroToggle compact />);
    await waitFor(() => expect(sw().hasAttribute("disabled")).toBe(false));
    flip();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't switch modes. Try again.");
    expect(alert.className).not.toMatch(/sr-only/);
  });
});


describe("switching opens the new mode's first page (audit 2026-12-16)", () => {
  it("Coaching opens Profile and Action opens Today; Recordings and a call page stay put", () => {
    expect(pageAfterSwitch("/dashboard/remote-sales/today", false)).toBe("/dashboard/remote-sales/profile");
    expect(pageAfterSwitch("/dashboard/remote-sales/pipeline", false)).toBe("/dashboard/remote-sales/profile");
    expect(pageAfterSwitch("/dashboard/remote-sales/library", true)).toBe("/dashboard/remote-sales/today");
    expect(pageAfterSwitch("/dashboard/remote-sales/today", true)).toBeNull();
    expect(pageAfterSwitch("/dashboard/remote-sales/recordings", true)).toBeNull();
    expect(pageAfterSwitch("/dashboard/remote-sales/calls/abc", false)).toBeNull();
  });
  it("a manager's Team, People and Settings stay put in either mode (supervisor round 2, 2026-12-24)", () => {
    for (const p of ["/dashboard/remote-sales/team", "/dashboard/remote-sales/people", "/dashboard/remote-sales/settings", "/dashboard/remote-sales/settings/"]) {
      expect(pageAfterSwitch(p, true)).toBeNull();
      expect(pageAfterSwitch(p, false)).toBeNull();
    }
    // A look-alike path is not one of them.
    expect(pageAfterSwitch("/dashboard/remote-sales/teams-old", false)).toBe("/dashboard/remote-sales/profile");
  });
  it("a tap on the other mode goes there", async () => {
    route.path = "/dashboard/remote-sales/today";
    fetchMock.mockImplementation(async (_u: string, init?: RequestInit) => new Response(JSON.stringify({ enabled: init?.method === "POST" ? false : true })));
    render(<RemoteMacroToggle compact />);
    await waitFor(() => expect(coaching().hasAttribute("disabled")).toBe(false));
    fireEvent.click(coaching());
    expect(route.push).toHaveBeenCalledWith("/dashboard/remote-sales/profile");
    route.path = "/dashboard/remote-sales/recordings";
  });
});
