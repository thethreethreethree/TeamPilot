// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Sweep 2026-12-25: a field changed while Create shift saved was never sent. Build another clears what was sent and
 * keeps that change, instead of wiping it with the rest of the form.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
import ScheduleBuildPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stub() {
  const st = { release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/events") && init?.method === "POST") {
      await new Promise<void>((r) => { st.release = r; });
      return ok({});
    }
    if (url.includes("/api/schedule/employees")) return ok({ employees: [] });
    return ok({});
  }));
  return st;
}
const val = (l: string | RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;

describe("Schedule builder: Build another keeps a change made while the shift saved", () => {
  it("a start time changed during the save stays; the sent date and end clear", async () => {
    const st = stub();
    render(<ScheduleBuildPage />);
    fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Create shift/ }));
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "10:00" } });
    await act(async () => { st.release(); });
    fireEvent.click(await screen.findByRole("button", { name: /Build another/ }));
    expect(val("Start")).toBe("10:00");
    expect(val("Date")).toBe("");
    expect(val(/End/)).toBe("");
  });

  it("with nothing changed, Build another starts empty", async () => {
    const st = stub();
    render(<ScheduleBuildPage />);
    fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Create shift/ }));
    await act(async () => { st.release(); });
    fireEvent.click(await screen.findByRole("button", { name: /Build another/ }));
    expect(val("Start")).toBe("");
    expect(val("Date")).toBe("");
  });
});
