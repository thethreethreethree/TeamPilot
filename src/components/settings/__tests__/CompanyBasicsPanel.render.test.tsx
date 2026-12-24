// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

// The company name and time zone for a module-locked account (supervisor 2026-12-24): read through /api/settings, shown
// read-only on that route's canEdit verdict, saved with only these two fields.
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import { CompanyBasicsPanel } from "../CompanyBasicsPanel";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ok = (body: unknown) => ({ ok: true, json: async () => body });

describe("CompanyBasicsPanel", () => {
  it("an admin edits the time zone and the save sends only the name and time zone", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "UTC" }, canEdit: true }));
    fetchMock.mockResolvedValueOnce(ok({ ok: true }));
    render(<CompanyBasicsPanel />);
    const tz = (await screen.findByLabelText("Time zone")) as HTMLInputElement;
    expect(tz.value).toBe("UTC");
    const save = screen.getByRole("button", { name: /save/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(tz, { target: { value: "America/Chicago" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe("/api/settings");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ timezone: "America/Chicago" });
    // A zone change carries the time zone note (2026-12-24).
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Company saved", "Dates follow the new time zone from the next page you open."),
    );
  });

  it("after a save the field shows the zone as the server stored it", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "UTC" }, canEdit: true }));
    fetchMock.mockResolvedValueOnce(ok({ ok: true, timezone: "America/Chicago" }));
    render(<CompanyBasicsPanel />);
    const tz = (await screen.findByLabelText("Time zone")) as HTMLInputElement;
    fireEvent.change(tz, { target: { value: "america/chicago" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(tz.value).toBe("America/Chicago"));
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body)).toEqual({ timezone: "america/chicago" });
    // Saved matches the field, so there is nothing left to save.
    expect((screen.getByRole("button", { name: /save/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a reply without a zone keeps the zone as typed", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "UTC" }, canEdit: true }));
    fetchMock.mockResolvedValueOnce(ok({ ok: true }));
    render(<CompanyBasicsPanel />);
    const tz = (await screen.findByLabelText("Time zone")) as HTMLInputElement;
    fireEvent.change(tz, { target: { value: "America/Denver" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(tz.value).toBe("America/Denver");
  });

  it("a name-only save says nothing about the time zone", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "America/Chicago" }, canEdit: true }));
    fetchMock.mockResolvedValueOnce(ok({ ok: true, timezone: "America/Chicago" }));
    render(<CompanyBasicsPanel />);
    const nameBox = (await screen.findByLabelText(/company name/i)) as HTMLInputElement;
    fireEvent.change(nameBox, { target: { value: "Onyx Sales" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Company saved"));
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body)).toEqual({ name: "Onyx Sales" });
    expect((screen.getByLabelText("Time zone") as HTMLInputElement).value).toBe("America/Chicago");
  });

  it("a member who may not edit sees the values read-only with no Save", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "America/New_York" }, canEdit: false }));
    render(<CompanyBasicsPanel />);
    const tz = (await screen.findByLabelText("Time zone")) as HTMLInputElement;
    expect(tz.value).toBe("America/New_York");
    expect(tz.closest("fieldset")?.disabled).toBe(true);
    expect(screen.getByText(/Only a company admin can change these/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^save$/i })).toBeNull();
  });

  it("the server's refusal is shown, not swallowed", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "UTC" }, canEdit: true }));
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Not a valid time zone (for example America/New_York)." }) });
    render(<CompanyBasicsPanel />);
    const tz = await screen.findByLabelText("Time zone");
    fireEvent.change(tz, { target: { value: "Mars/Base" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not a valid time zone");
  });

  it("offers this device's time zone when it differs", async () => {
    fetchMock.mockResolvedValueOnce(ok({ company: { name: "Onyx", timezone: "Pacific/Kiritimati" }, canEdit: true }));
    render(<CompanyBasicsPanel />);
    const tz = (await screen.findByLabelText("Time zone")) as HTMLInputElement;
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (device === "Pacific/Kiritimati") return;
    fireEvent.click(screen.getByRole("button", { name: /Use this device/ }));
    expect(tz.value).toBe(device);
  });

  it("a failed load says so", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Not authenticated or no company." }) });
    render(<CompanyBasicsPanel />);
    expect((await screen.findByRole("alert")).textContent).toContain("Not authenticated");
  });
});
