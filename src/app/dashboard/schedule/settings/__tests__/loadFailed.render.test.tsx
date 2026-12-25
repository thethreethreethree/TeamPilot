// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-24 sweep: when the schedule settings could not be read, the page still drew the form with the defaults (UTC,
 * a Monday week, no name) under a small error line, and Save was live, so one Save wrote the defaults over the
 * company's real settings. A failed read now shows no form, only the failure with Try again.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import ScheduleSettingsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const real = { timezone: "America/Chicago", workweekStart: 0, scheduleName: "Front desk" };

describe("Schedule settings: a failed read never offers the defaults to save", () => {
  it("shows no form and nothing to save, then Try again shows the real settings", async () => {
    let reads = 0;
    const patches: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") { patches.push(init.body); return { ok: true, status: 200, json: async () => real }; }
      if (url.includes("/api/schedule/settings")) {
        reads += 1;
        return reads === 1 ? { ok: false, status: 500, json: async () => ({ error: "Couldn't load settings." }) } : { ok: true, status: 200, json: async () => real };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    render(<ScheduleSettingsPage />);
    await screen.findByText(/Couldn.t load the schedule settings, so they are not shown here/);
    expect(screen.queryByRole("button", { name: /Save settings/ })).toBeNull();
    expect(screen.queryByLabelText("Timezone")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(((await screen.findByLabelText("Timezone")) as HTMLSelectElement).value).toBe("America/Chicago");
    expect((screen.getByLabelText("Schedule name") as HTMLInputElement).value).toBe("Front desk");
    expect(screen.queryByText(/Couldn.t load the schedule settings/)).toBeNull();
    expect(patches).toHaveLength(0);
  });

  it("a dropped connection shows the same line, and a signed-out read offers Sign in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const first = render(<ScheduleSettingsPage />);
    await screen.findByText(/Couldn.t load the schedule settings/);
    expect(screen.queryByRole("button", { name: /Save settings/ })).toBeNull();
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) })));
    render(<ScheduleSettingsPage />);
    await screen.findByText(/Your sign-in has ended\. Sign in again\./);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save settings/ })).toBeNull();
  });
});
