// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";
import { AddAgentDialog } from "../AddAgentDialog";

/**
 * 2026-11-23 sweep: a failed read of the team passwords was shown as "No team password yet — create one", which
 * invites a duplicate. A failure now says so; a real empty list still reads as empty.
 */
const res = (ok: boolean, body: unknown) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("team password dialogs on a failed read", () => {
  it("Team passwords: a failure is not 'no passwords yet'; an empty answer is", async () => {
    vi.stubGlobal("fetch", vi.fn(() => res(false, {})));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    expect(await screen.findByText(/Couldn.t load the team passwords/)).toBeTruthy();
    expect(screen.queryByText(/No team passwords yet/)).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => res(true, { passwords: [] })));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    expect(await screen.findByText(/No team passwords yet/)).toBeTruthy();
  });
  it("Add user → new user: a failure is not 'create one first'", async () => {
    vi.stubGlobal("fetch", vi.fn(() => res(false, {})));
    render(<AddAgentDialog open onClose={() => {}} onAdded={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /new/i }));
    expect(await screen.findByText(/Couldn.t load the team passwords/)).toBeTruthy();
    expect(screen.queryByText(/No team password yet/)).toBeNull();
  });
  it("names the product it adds people to: Remote Sales from its People page, Sales Coach by default (2026-12-24)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => res(true, { passwords: [] })));
    render(<AddAgentDialog open onClose={() => {}} onAdded={() => {}} product="Remote Sales" />);
    expect(await screen.findByText("Remote Sales access")).toBeTruthy();
    expect(screen.queryByText("Sales Coach access")).toBeNull();
    cleanup();
    render(<AddAgentDialog open onClose={() => {}} onAdded={() => {}} />);
    expect(await screen.findByText("Sales Coach access")).toBeTruthy();
  });
});

describe("team passwords: a failed delete or copy says so", () => {
  const PW = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
  it("a refused delete puts the password back and says it is still active", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) =>
      init?.method === "DELETE" ? res(false, {}) : res(true, { passwords: [PW] })));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't delete that team password\. It's still active/);
    expect(await screen.findByText("Door team")).toBeTruthy();
  });
  it("a refused delete whose reload also fails keeps the list and says it may be out of date (2026-12-24)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return res(false, {});
      reads += 1;
      return reads === 1 ? res(true, { passwords: [PW] }) : res(false, {});
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Couldn.t refresh the list\. What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText(/It's still active/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the team passwords/)).toBeNull();
  });
  it("a blocked clipboard says to copy by hand", async () => {
    vi.stubGlobal("fetch", vi.fn(() => res(true, { passwords: [PW] })));
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("blocked")) } });
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Copy password"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/blocked copying/);
  });
});

describe("Add agent: a blocked copy of the invitation link says so", () => {
  it("shows an alert instead of doing nothing", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) =>
      u === "/api/team/add-member" ? res(true, { mode: "invited", code: "abc123" }) : res(true, { passwords: [] })));
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("blocked")) } });
    render(<AddAgentDialog open onClose={() => {}} onAdded={() => {}} />);
    const email = await screen.findByPlaceholderText(/@/);
    fireEvent.change(email, { target: { value: "rep@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Add to team/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Copy$/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/blocked copying/);
  });
  it("the bin asks first; Keep it sends nothing (audit 2026-12-15)", async () => {
    const PW = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
    const f = vi.fn((_u: string, init?: RequestInit) => (init?.method === "DELETE" ? res(true, { ok: true }) : res(true, { passwords: [PW] })));
    vi.stubGlobal("fetch", f);
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    expect(screen.getByText("Delete it?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(f.mock.calls.filter(([, i]) => i?.method === "DELETE")).toHaveLength(0);
    expect(screen.getByText("Door team")).toBeTruthy();
    fireEvent.click(screen.getByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(f.mock.calls.filter(([, i]) => i?.method === "DELETE")).toHaveLength(1);
  });
});
