// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Cross-exam round 38: the route stores a webhook address as the browser's URL spells it ("https://a.example" becomes
 * "https://a.example/"). After an add with no answer, the list read again holds that spelling, and it is matched by
 * new URL(...).toString(), so the add is seen as made and the box clears; matched only as typed, it was held.
 */
const fetchMock = vi.fn();
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const TYPED = "https://hooks.example.com";
const STORED = { id: "e1", url: "https://hooks.example.com/", events: ["call.scored"], enabled: true, active: true, lastStatus: null, lastAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  let adds = 0;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/webhooks") && init?.method === "POST") { adds += 1; throw new TypeError("Failed to fetch"); }
    if (u.includes("/webhooks")) return res(200, { configured: true, endpoints: adds ? [STORED] : [] });
    if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (u.includes("/audit")) return res(200, { rows: [], more: false });
    if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
    if (u.includes("/erasure")) return res(200, { unfinished: [] });
    return res(200, {});
  });
});
afterEach(cleanup);

describe("Adding a webhook: the address as the route spells it (round 38)", () => {
  it("a list read again that holds the browser's spelling of the address settles the add", async () => {
    render(<ProtectionSettings />);
    const box = (await screen.findByLabelText("Add an address")) as HTMLInputElement;
    fireEvent.change(box, { target: { value: TYPED } });
    fireEvent.click(screen.getByRole("button", { name: /Add webhook/ }));
    expect(await screen.findByText("The server did not answer, but the address was added. It is in the list above.")).toBeTruthy();
    expect(box.value).toBe("");
    expect(screen.queryByText(/may have been added/)).toBeNull();
  });
});
