// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * 2026-12-24 sweep: a write whose answer never came back was reported as not having happened. Filling a gap said "The
 * gap is still open"; adding a requirement said "Couldn't reach the server." and a second press could add the same
 * floor twice (requirements combine). Both now read the gaps again and say to check.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[][] }));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: (...a: string[]) => toasts.error.push(a) }) }));

import CoveragePage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.error.length = 0;
});
const GAP = { shiftId: "s1", date: "2026-12-28", start: "09:00", end: "17:00", assigned: 0, gaps: [{ kind: "headcount", need: 1 }], candidates: [{ employeeId: "e2", name: "Sam Cover", currentHours: 20 }] };

/** Reads answer with the gap first and none after; writes answer with `write`. */
function serve(write: () => Promise<unknown>) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return write();
    if (url.includes("/api/schedule/coverage")) {
      reads += 1;
      return { ok: true, status: 200, json: async () => ({ requirements: [], gaps: reads === 1 ? [GAP] : [] }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  return () => reads;
}
const noAnswer = async () => { throw new TypeError("Failed to fetch"); };

describe("Coverage: a write with no answer", () => {
  it("filling a gap says the person may have been assigned and reads the gaps again", async () => {
    const reads = serve(noAnswer);
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
    await waitFor(() => expect(toasts.error).toContainEqual(["The server did not answer", "Sam Cover may have been assigned. Check the gaps below before assigning again."]));
    await waitFor(() => expect(reads()).toBe(2));
    expect(toasts.error.flat().join(" ")).not.toMatch(/still open/);
  });

  it("adding a requirement says it may have been saved, reads the list again, and keeps the form", async () => {
    const reads = serve(noAnswer);
    render(<CoveragePage />);
    await screen.findByRole("button", { name: /Sam Cover/ });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    expect(await screen.findByText("The server did not answer, so the requirement may have been saved. Check the list below before adding it again.")).toBeTruthy();
    expect(reads()).toBe(2);
    expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe("2");
  });

  // Supervisor round 27: a gateway page or a timeout with no sentence can come after the write landed.
  it("a gateway page on adding is read as no answer and reads the list again", async () => {
    const reads = serve(async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("html"); } }));
    render(<CoveragePage />);
    await screen.findByRole("button", { name: /Sam Cover/ });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    expect(await screen.findByText("The server did not answer, so the requirement may have been saved. Check the list below before adding it again.")).toBeTruthy();
    expect(reads()).toBe(2);
    expect(screen.queryByText("Couldn't save. Try again.")).toBeNull();
  });

  it("a timeout on filling says the person may have been assigned", async () => {
    const reads = serve(async () => ({ ok: false, status: 408, json: async () => ({}) }));
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
    await waitFor(() => expect(toasts.error).toContainEqual(["The server did not answer", "Sam Cover may have been assigned. Check the gaps below before assigning again."]));
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("a signed-out refusal on adding says the sign-in has ended", async () => {
    serve(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) }));
    render(<CoveragePage />);
    await screen.findByRole("button", { name: /Sam Cover/ });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });

  it("a signed-out refusal on filling says the sign-in has ended", async () => {
    serve(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) }));
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't assign that shift", "Your sign-in has ended. Sign in again."]));
  });

  it("a signed-out refusal on removing says the sign-in has ended", async () => {
    const REQ = { id: "r1", appliesTo: "shift", minHeadcount: 2, minByRole: {}, timeWindow: null };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return { ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) };
      return { ok: true, status: 200, json: async () => ({ requirements: [REQ], gaps: [] }) };
    }));
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
