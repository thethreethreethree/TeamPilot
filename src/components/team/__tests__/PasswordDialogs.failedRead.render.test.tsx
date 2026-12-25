// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";
import { AddAgentDialog } from "../AddAgentDialog";

/**
 * 2026-11-23 sweep: a failed read of the team passwords was shown as "No team password yet — create one", which
 * invites a duplicate. A failure now says so; a real empty list still reads as empty.
 */
const res = (ok: boolean, body: unknown) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
// A delete the route refused (it answered): the password is still there. A 500 with no sentence is no answer at all.
const refused = () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({}), text: () => Promise.resolve("{}") });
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
  it("Team passwords: a failed first read offers Try again, which shows the list when it reads (2026-12-24)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(() => (++reads === 1 ? res(false, {}) : res(true, { passwords: [] }))));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText(/Couldn.t load the team passwords/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No team passwords yet/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the team passwords/)).toBeNull();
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
      init?.method === "DELETE" ? refused() : res(true, { passwords: [PW] })));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't delete that team password\. It's still active/);
    expect(await screen.findByText("Door team")).toBeTruthy();
  });
  it("a refused delete whose reload also fails keeps the list and says it may be out of date (2026-12-24)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return refused();
      reads += 1;
      return reads === 1 ? res(true, { passwords: [PW] }) : res(false, {});
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Couldn.t refresh the list\. What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText(/It's still active/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the team passwords/)).toBeNull();
    // The password the server refused to delete is still listed.
    expect(screen.getByText(PW.title)).toBeTruthy();
  });
  it("a delete with no answer does not say it is still active: it may have gone through, and the list is read again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      return res(true, { passwords: reads === 1 ? [PW] : [] });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have gone through/);
    expect(screen.queryByText(/It's still active/)).toBeNull();
    await waitFor(() => expect(screen.queryByText("Door team")).toBeNull());
    expect(reads).toBe(2);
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

describe("team passwords: a refused delete puts the row back at its place (cross-exam 2026-12-24)", () => {
  it("the middle of three comes back in the middle, even when the reload fails", async () => {
    const rows = ["Alpha team", "Bravo team", "Charlie team"].map((title, i) => ({ id: `p${i}`, title, secret: `Zz9!synthetic-${i}`, created_at: "2026-12-01" }));
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return refused();
      reads += 1;
      return reads === 1 ? res(true, { passwords: rows }) : res(false, {});
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText("Charlie team");
    fireEvent.click(screen.getAllByTitle("Delete")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText(/It's still active/);
    await screen.findByText(/Couldn.t refresh the list/);
    const text = document.body.textContent ?? "";
    const at = rows.map((r) => text.indexOf(r.title));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect(at[0]! < at[1]! && at[1]! < at[2]!).toBe(true);
  });

  it("Team passwords: an older reload that lands after a newer one does not take back a password just created (cross-exam 2026-12-24)", async () => {
    const PW = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
    const NEW = { id: "p2", title: "Night team", secret: "Yy8!synthetic-pass", created_at: "2026-12-24" };
    let server = [PW];
    let reads = 0;
    const held: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return refused();
      if (init?.method === "POST") { server = [PW, NEW]; return res(true, { ok: true }); }
      reads += 1;
      const snapshot = server.slice();
      // The reload after the refused delete is slow; it answers with the list as it was when it was asked.
      if (reads === 2) return new Promise((r) => held.push(() => r({ ok: true, status: 200, json: () => Promise.resolve({ passwords: snapshot }) })));
      return res(true, { passwords: snapshot });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: NEW.title } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: NEW.secret } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText(NEW.title)).toBeTruthy();
    held.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(NEW.title)).toBeTruthy();
  });
  it("Team passwords: a deleted row does not come back from a read that started before the delete (cross-exam round 5)", async () => {
    const A = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
    const B = { id: "p2", title: "Night team", secret: "Yy8!synthetic-pass", created_at: "2026-12-02" };
    let server = [A, B];
    let reads = 0;
    const held: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        const { id } = JSON.parse(String(init.body)) as { id: string };
        if (id === "p1") return res(false, {});
        server = server.filter((p) => p.id !== id);
        return res(true, { ok: true });
      }
      reads += 1;
      const snapshot = server.slice();
      if (reads === 2) return res(false, {});
      if (reads === 3) return new Promise((r) => held.push(() => r({ ok: true, status: 200, json: () => Promise.resolve({ passwords: snapshot }) })));
      return res(true, { passwords: snapshot });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText(B.title);
    fireEvent.click(screen.getAllByTitle("Delete")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText(/Couldn.t refresh the list/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getAllByTitle("Delete")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText(B.title)).toBeNull());
    held.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(B.title)).toBeNull();
    expect(screen.getByText(A.title)).toBeTruthy();
  });
  it("Team passwords: an older read that lands while the delete is still out cannot keep the row, even if the next read fails (cross-exam round 6)", async () => {
    const A = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
    const B = { id: "p2", title: "Night team", secret: "Yy8!synthetic-pass", created_at: "2026-12-02" };
    let reads = 0;
    const heldRead: Array<() => void> = [];
    const heldDelete: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        const { id } = JSON.parse(String(init.body)) as { id: string };
        if (id === "p1") return res(false, {});
        return new Promise((r) => heldDelete.push(() => r({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) })));
      }
      reads += 1;
      if (reads === 2 || reads >= 4) return res(false, {});
      if (reads === 3) return new Promise((r) => heldRead.push(() => r({ ok: true, status: 200, json: () => Promise.resolve({ passwords: [A, B] }) })));
      return res(true, { passwords: [A, B] });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText(B.title);
    fireEvent.click(screen.getAllByTitle("Delete")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText(/Couldn.t refresh the list/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(heldRead.length).toBe(1));
    fireEvent.click(screen.getAllByTitle("Delete")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(heldDelete.length).toBe(1));
    heldRead.forEach((go) => go());
    await screen.findByText(B.title);
    heldDelete.forEach((go) => go());
    await waitFor(() => expect(reads).toBe(4));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(B.title)).toBeNull();
    expect(screen.getByText(A.title)).toBeTruthy();
  });
  it("Team passwords: Try again on the refresh line reads again and clears it when the read lands", async () => {
    const PW = { id: "p1", title: "Door team", secret: "Zz9!synthetic-pass", created_at: "2026-12-01" };
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return refused();
      reads += 1;
      return reads === 2 ? res(false, {}) : res(true, { passwords: [PW] });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText(/Couldn.t refresh the list/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn.t refresh the list/)).toBeNull());
    expect(reads).toBe(3);
    expect(screen.getByText(PW.title)).toBeTruthy();
  });
});
