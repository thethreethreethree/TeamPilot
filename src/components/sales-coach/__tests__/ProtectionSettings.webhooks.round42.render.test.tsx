// @vitest-environment jsdom
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Review round 42 (PS2): after a lost add's Try again failed a second time, the held line no longer went when the
 * address changed, because the line it was matched against still had the first sentence.
 */
const fetchMock = vi.fn();
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
afterEach(cleanup);

it("PS2: after a second failed read, the held add line still goes once the address changes", async () => {
  let lists = 0;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/webhooks") && init?.method === "POST") throw new TypeError("Failed to fetch");
    if (u.includes("/webhooks")) return ++lists === 1 ? res(200, { configured: true, endpoints: [] }) : res(500, {});
    if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (u.includes("/audit")) return res(200, { rows: [], more: false });
    if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
    if (u.includes("/erasure")) return res(200, { unfinished: [] });
    return res(200, {});
  });
  render(<ProtectionSettings />);
  const box = (await screen.findByLabelText("Add an address")) as HTMLInputElement;
  const panel = () => screen.getByRole("region", { name: "Webhooks" });
  const FAILED = /may have been added, and the list could not be read again\. Add webhook waits until Try again reads it/;
  fireEvent.change(box, { target: { value: "https://hooks.example.com/in" } });
  fireEvent.click(screen.getByRole("button", { name: /Add webhook/ }));
  await within(panel()).findByText(FAILED);
  await act(async () => { fireEvent.click(within(panel()).getByRole("button", { name: "Try again" })); });
  expect(within(panel()).getByText(FAILED).textContent).toContain("It still did not load.");
  fireEvent.change(box, { target: { value: "https://other.example.com/in" } });
  expect(within(panel()).queryByText(FAILED)).toBeNull();
  expect(within(panel()).queryByRole("button", { name: "Try again" })).toBeNull();
});
