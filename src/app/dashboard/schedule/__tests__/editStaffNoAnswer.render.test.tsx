// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import RosterPage from "../page";

/**
 * Editing or deactivating a staff member whose answer never came back (supervisor round 28) said "Couldn't reach the
 * server." though the change may have been saved. It now says so and reads the roster again; an edit keeps its form open
 * with what was typed, since saving the same values again does no harm.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stub(patch: () => Promise<Response>) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return patch();
    reads += 1;
    return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: "active" }] }));
  }));
  return () => reads;
}
async function openEdit() {
  render(<RosterPage />);
  fireEvent.click(await screen.findByRole("button", { name: /^Edit/ }));
  fireEvent.change(screen.getAllByLabelText("Name")[1]!, { target: { value: "Ana López" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
const MAY = "The server did not answer, so the changes may have been saved. Press Save again to make sure: saving them twice does no harm.";

describe("editing a staff member", () => {
  it("no answer says it may have been saved, reads the roster again and keeps the form with what was typed", async () => {
    const reads = stub(async () => { throw new TypeError("Failed to fetch"); });
    await openEdit();
    expect((await screen.findByRole("alert")).textContent).toBe(MAY);
    await waitFor(() => expect(reads()).toBe(2));
    expect((screen.getAllByLabelText("Name")[1] as HTMLInputElement).value).toBe("Ana López");
  });

  it("reading the roster again keeps the edit row mounted, so the cursor stays in the field (cross-exam round 29)", async () => {
    // The second read waits, so the screen can be checked while it is under way.
    let release: () => void = () => {};
    let reads = 0;
    const ROSTER = { employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: "active" }] };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify(ROSTER));
    }));
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Edit/ }));
    const name = screen.getAllByLabelText("Name")[1] as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Ana López" } });
    name.focus();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(reads).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    // While the roster is read again: no loading line in place of the list, and the same field, still focused.
    expect(screen.queryByText(/Loading roster/)).toBeNull();
    expect(screen.getAllByLabelText("Name")[1]).toBe(name);
    expect(document.activeElement).toBe(name);
    release();
    await screen.findByText(MAY);
    expect(screen.getAllByLabelText("Name")[1]).toBe(name);
  });

  it("a second read that fails keeps the list and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: "active" }] }));
    }));
    await openEdit();
    expect(await screen.findByText(/Couldn.t read the roster again/)).toBeTruthy();
    expect(screen.queryByText(/This is an error, not an empty team/)).toBeNull();
    expect((screen.getAllByLabelText("Name")[1] as HTMLInputElement).value).toBe("Ana López");
  });

  it("a second read the server refuses also keeps the list and the open edit row (cross-exam round 30, M63)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) return new Response(JSON.stringify({ error: "x" }), { status: 500 });
      return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: "active" }] }));
    }));
    await openEdit();
    expect(await screen.findByText(/Couldn.t read the roster again/)).toBeTruthy();
    expect(screen.queryByText(/This is an error, not an empty team/)).toBeNull();
    expect((screen.getAllByLabelText("Name")[1] as HTMLInputElement).value).toBe("Ana López");
  });

  it("a gateway page with no sentence is treated the same way", async () => {
    stub(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    await openEdit();
    expect((await screen.findByRole("alert")).textContent).toBe(MAY);
  });

  it("a refusal keeps its own words", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }));
    await openEdit();
    expect((await screen.findByRole("alert")).textContent).toBe("Only a manager can update staff.");
  });
});

describe("deactivating a staff member", () => {
  it("no answer says it may have been done and reads the roster again", async () => {
    const reads = stub(async () => { throw new TypeError("Failed to fetch"); });
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so Ana Lopez may have been deactivated. The list below was read again: check it before pressing again.",
    );
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("no answer and a re-read that works: the list shows the status the read found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: reads === 1 ? "active" : "inactive" }] }));
    }));
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    expect(await screen.findByText(/Ana Lopez may have been deactivated\. The list below was read again: check it before pressing again\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reactivate" })).toBeTruthy();
  });

  it("no answer and a re-read that fails: says the list could not be read, and keeps the list as it was", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: "active" }] }));
    }));
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    expect(await screen.findByText(
      /^The server did not answer, so Ana Lopez may have been deactivated, and the list could not be read again\. Press Try again to read it, and check it before pressing again\./,
    )).toBeTruthy();
    expect(screen.queryByText(/was read again/)).toBeNull();
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeTruthy();
    expect(screen.getByText("Ana Lopez")).toBeTruthy();
  });
});

// Sweep 2026-12-25: the line said to reload the page, which threw away an open edit. Try again reads the roster in place.
describe("Try again after a status change whose read failed", () => {
  function stubReads(failing: (n: number) => boolean) {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (failing(reads)) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana Lopez", role: null, skills: [], maxHoursWeek: null, status: reads >= 3 ? "inactive" : "active" }] }));
    }));
    return () => reads;
  }

  it("a read that works settles the line into its read-again form and shows the status read", async () => {
    stubReads((n) => n === 2);
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    const line = await screen.findByText(/may have been deactivated, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so Ana Lopez may have been deactivated. The list below was read again: check it before pressing again.",
    );
    expect(screen.getByRole("button", { name: "Reactivate" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a read that fails again keeps the line and its Try again", async () => {
    const reads = stubReads((n) => n > 1);
    render(<RosterPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    const line = await screen.findByText(/may have been deactivated, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(within(screen.getByText(/may have been deactivated, and the list could not be read again/)).getByRole("button", { name: "Try again" })).toBeTruthy());
  });
});
