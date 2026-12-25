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
    expect(await screen.findByText("The server did not answer, and this requirement is not in the list below, so it was probably not saved. Press Add again anyway to add it.")).toBeTruthy();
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
    expect(await screen.findByText("The server did not answer, and this requirement is not in the list below, so it was probably not saved. Press Add again anyway to add it.")).toBeTruthy();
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

  // Round 36: Add stayed live with the same form, so one more press added the same floor twice.
  // Supervisor round 37: Add then waited until the form changed, so the same true floor could never be added.
  it("adding with no answer turns Add into Add again anyway while the form is the one sent; a change brings back Add", async () => {
    let posts = 0;
    serve(async () => { posts += 1; throw new TypeError("Failed to fetch"); });
    render(<CoveragePage />);
    await screen.findByRole("button", { name: /Sam Cover/ });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    await screen.findByText(/so it was probably not saved/);
    expect(screen.queryByRole("button", { name: /^Add$/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add again anyway" }));
    await waitFor(() => expect(posts).toBe(2));
    await screen.findByRole("button", { name: "Add again anyway" });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "3" } });
    expect((screen.getByRole("button", { name: /^Add$/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/so it was probably not saved/)).toBeNull();
  });

  // Supervisor round 37, broken 1: the reason lived in the form's error line, which Remove cleared while Add stayed held.
  it("the hold's reason stays after Remove clears the error line", async () => {
    const REQ = { id: "r1", appliesTo: "shift", minHeadcount: 5, minByRole: {}, timeWindow: null };
    let deleted = false;
    let readsAfterDelete = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (init?.method === "DELETE") { deleted = true; return { ok: true, status: 200, json: async () => ({ ok: true }) }; }
      if (deleted) readsAfterDelete += 1;
      return { ok: true, status: 200, json: async () => ({ requirements: [REQ], gaps: [] }) };
    }));
    render(<CoveragePage />);
    await screen.findByRole("button", { name: "Remove" });
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    await screen.findByText(/so it was probably not saved/);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(readsAfterDelete).toBe(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText(/so it was probably not saved/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add again anyway" })).toBeTruthy();
  });

  it("a re-read that shows the new requirement means it was saved: the form empties", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      const made = { id: "r9", appliesTo: "day", minHeadcount: 2, minByRole: {}, timeWindow: null };
      return { ok: true, status: 200, json: async () => ({ requirements: reads === 1 ? [] : [made], gaps: [] }) };
    }));
    render(<CoveragePage />);
    await screen.findByText(/No coverage requirements yet/);
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    await waitFor(() => expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    expect(await screen.findByText(/every day/)).toBeTruthy();
  });

  it("a success keeps a requirement typed while it saved", async () => {
    let answer: (v: unknown) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Promise((r) => (answer = r));
      return { ok: true, status: 200, json: async () => ({ requirements: [], gaps: [] }) };
    }));
    render(<CoveragePage />);
    await screen.findByText(/No coverage requirements yet/);
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "4" } });
    answer({ ok: true, status: 201, json: async () => ({ ok: true }) });
    await waitFor(() => expect((screen.getByRole("button", { name: /^Add$/ }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe("4");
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
