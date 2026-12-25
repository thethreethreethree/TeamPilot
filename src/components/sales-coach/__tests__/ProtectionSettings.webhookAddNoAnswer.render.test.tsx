// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Supervisor round 28: adding a webhook with no answer said "Couldn't reach the server." with the address still in the
 * box, and the route makes a new endpoint on every add, so a second press sent every event to the receiver twice. Now
 * it says the address may have been added and reads the list again; the address stays where it was typed.
 */
const fetchMock = vi.fn();
const res = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const ENDPOINT = { id: "e1", url: "https://hooks.example.com/in", events: ["call.scored"], enabled: true, active: true, lastStatus: null, lastAt: null };

function serve(addAnswer: () => Promise<Response>) {
  const seen = { lists: 0, adds: 0 };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/webhooks") && init?.method === "POST") { seen.adds += 1; return addAnswer(); }
    if (u.includes("/webhooks")) { seen.lists += 1; return res(200, { configured: true, endpoints: seen.adds ? [ENDPOINT] : [] }); }
    if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (u.includes("/audit")) return res(200, { rows: [], more: false });
    if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
    if (u.includes("/erasure")) return res(200, { unfinished: [] });
    return res(200, {});
  });
  return seen;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

async function addOne() {
  render(<ProtectionSettings />);
  const box = (await screen.findByLabelText("Add an address")) as HTMLInputElement;
  fireEvent.change(box, { target: { value: ENDPOINT.url } });
  fireEvent.click(screen.getByRole("button", { name: /Add webhook/ }));
  return box;
}
const MAY = /the list read again does not show this address, so it was probably not added\. Press Add webhook again anyway to add it\./;
const LANDED = "The server did not answer, but the address was added. It is in the list above.";

describe("Adding a webhook with no clear answer", () => {
  // Supervisor round 36: a new endpoint at this address in the list read again was added: the box clears and says so.
  it("no answer and the list read again shows the address: the box clears and says it was added", async () => {
    const seen = serve(async () => { throw new TypeError("Failed to fetch"); });
    const box = await addOne();
    const listsBefore = seen.lists;
    expect(await screen.findByText(LANDED)).toBeTruthy();
    await vi.waitFor(() => expect(seen.lists).toBe(listsBefore + 1));
    expect(screen.getByText(ENDPOINT.url)).toBeTruthy();
    expect(box.value).toBe("");
  });

  it("a gateway page with no sentence, and the list does not show it: says it may have been added and keeps the address", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/webhooks") && init?.method === "POST") return res(504, "<html>Gateway timeout</html>");
      if (u.includes("/webhooks")) return res(200, { configured: true, endpoints: [] });
      if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (u.includes("/audit")) return res(200, { rows: [], more: false });
      if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
      if (u.includes("/erasure")) return res(200, { unfinished: [] });
      return res(200, {});
    });
    const box = await addOne();
    expect((await screen.findByText(MAY)).textContent).not.toMatch(/reach the server/);
    expect(box.value).toBe(ENDPOINT.url);
  });

  it("no answer and a re-read that fails: says the list could not be read, and keeps the list on screen", async () => {
    const OLD = { ...ENDPOINT, id: "e0", url: "https://old.example.com/in" };
    let lists = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/webhooks") && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (u.includes("/webhooks")) { lists += 1; if (lists > 1) throw new TypeError("Failed to fetch"); return res(200, { configured: true, endpoints: [OLD] }); }
      if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (u.includes("/audit")) return res(200, { rows: [], more: false });
      if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
      if (u.includes("/erasure")) return res(200, { unfinished: [] });
      return res(200, {});
    });
    const box = await addOne();
    expect(await screen.findByText(/^The server did not answer, so the address may have been added, and the list could not be read again\. Add webhook waits until Try again reads it, because a second endpoint would get every event twice\./)).toBeTruthy();
    expect(screen.getByText(OLD.url)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t refresh webhooks/)).toBeNull();
    expect(box.value).toBe(ENDPOINT.url);
  });

  // Sweep 2026-12-25: reloading the page threw away the address kept in the box; Try again reads the list in place.
  for (const [name, shows] of [["shows the address", true], ["does not show it", false]] as const) {
    it(`no answer, a failed re-read, then Try again whose read ${name}`, async () => {
      let lists = 0;
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (u.includes("/webhooks") && init?.method === "POST") throw new TypeError("Failed to fetch");
        if (u.includes("/webhooks")) {
          lists += 1;
          if (lists === 2) throw new TypeError("Failed to fetch");
          return res(200, { configured: true, endpoints: lists > 2 && shows ? [ENDPOINT] : [] });
        }
        if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
        if (u.includes("/audit")) return res(200, { rows: [], more: false });
        if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
        if (u.includes("/erasure")) return res(200, { unfinished: [] });
        return res(200, {});
      });
      const box = await addOne();
      await screen.findByText(/Add webhook waits until Try again reads it/);
      fireEvent.click(within(screen.getByRole("region", { name: "Webhooks" })).getByRole("button", { name: "Try again" }));
      if (shows) {
        expect(await screen.findByText(LANDED)).toBeTruthy();
        expect(box.value).toBe("");
      } else {
        expect(await screen.findByText(MAY)).toBeTruthy();
        expect(box.value).toBe(ENDPOINT.url);
        expect((screen.getByRole("button", { name: "Add webhook again anyway" }) as HTMLButtonElement).disabled).toBe(false);
      }
      expect(within(screen.getByRole("region", { name: "Webhooks" })).queryByRole("button", { name: "Try again" })).toBeNull();
      expect(lists).toBe(3);
    });
  }

  it("a refusal with a sentence shows it", async () => {
    serve(async () => res(400, { error: "Use an https address." }));
    await addOne();
    expect(await screen.findByText("Use an https address.")).toBeTruthy();
  });
});

describe("Turning a webhook off with no answer", () => {
  function serveOff(second: "works" | "fails") {
    let lists = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/webhooks") && init?.method === "PATCH") throw new TypeError("Failed to fetch");
      if (u.includes("/webhooks")) {
        lists += 1;
        if (lists > 1 && second === "fails") throw new TypeError("Failed to fetch");
        return res(200, { configured: true, endpoints: [{ ...ENDPOINT, active: lists === 1 }] });
      }
      if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (u.includes("/audit")) return res(200, { rows: [], more: false });
      if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
      if (u.includes("/erasure")) return res(200, { unfinished: [] });
      return res(200, {});
    });
  }
  async function turnOff() {
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off…" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  }

  it("a re-read that works says the list was read again", async () => {
    serveOff("works");
    await turnOff();
    expect(await screen.findByText("The server did not answer, so it may have been turned off. The list above was read again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off…" })).toBeNull();
  });

  it("a re-read that fails says the list could not be read, and keeps the list as it was", async () => {
    serveOff("fails");
    await turnOff();
    expect(await screen.findByText(/^The server did not answer, so it may have been turned off, and the list could not be read again\. Press Try again to read it, and check it\./)).toBeTruthy();
    expect(screen.getByText(ENDPOINT.url)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn off…" })).toBeTruthy();
  });

  it("Try again after that reads the list and says it was read (sweep 2026-12-25)", async () => {
    let lists = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/webhooks") && init?.method === "PATCH") throw new TypeError("Failed to fetch");
      if (u.includes("/webhooks")) {
        lists += 1;
        if (lists === 2) throw new TypeError("Failed to fetch");
        return res(200, { configured: true, endpoints: [{ ...ENDPOINT, active: lists === 1 }] });
      }
      if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (u.includes("/audit")) return res(200, { rows: [], more: false });
      if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
      if (u.includes("/erasure")) return res(200, { unfinished: [] });
      return res(200, {});
    });
    await turnOff();
    await screen.findByText(/Press Try again to read it/);
    fireEvent.click(within(screen.getByRole("region", { name: "Webhooks" })).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, so it may have been turned off. The list above was read again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off…" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Webhooks" })).queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
