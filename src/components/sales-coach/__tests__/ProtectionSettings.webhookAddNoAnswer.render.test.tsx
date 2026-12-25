// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Supervisor round 28: adding a webhook with no answer said "Couldn't reach the server." with the address still in the
 * box, and the route makes a new endpoint on every add, so a second press sent every event to the receiver twice. Now
 * it says the address may have been added and reads the list again; the address stays where it was typed.
 */
const fetchMock = vi.fn();
const res = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const ENDPOINT = { id: "e1", url: "https://hooks.example.com/in", events: ["call.scored"], enabled: true, lastStatus: null, lastAt: null };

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
const MAY = /may have been added\. Check the list below before adding it again/;

describe("Adding a webhook with no clear answer", () => {
  it("no answer says it may have been added, reads the list again, and keeps the address", async () => {
    const seen = serve(async () => { throw new TypeError("Failed to fetch"); });
    const box = await addOne();
    const listsBefore = seen.lists;
    expect((await screen.findByText(MAY)).textContent).not.toMatch(/reach the server/);
    await vi.waitFor(() => expect(seen.lists).toBe(listsBefore + 1));
    expect(box.value).toBe(ENDPOINT.url);
  });

  it("a gateway page with no sentence says the same", async () => {
    serve(async () => res(504, "<html>Gateway timeout</html>"));
    await addOne();
    expect(await screen.findByText(MAY)).toBeTruthy();
  });

  it("a refusal with a sentence shows it", async () => {
    serve(async () => res(400, { error: "Use an https address." }));
    await addOne();
    expect(await screen.findByText("Use an https address.")).toBeTruthy();
  });
});
