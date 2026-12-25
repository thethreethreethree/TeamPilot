// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Settings → Protection: a read whose answer is cut off is a failed read (2026-12-24). Before, the retention section
 * and the webhooks section each threw on a cut-off body and showed Loading… for good, and a webhooks read that failed
 * outright did the same with a line further down.
 */
const fetchMock = vi.fn();
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const cutOff = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } });
const RET = { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null };

function serve(over: { retention?: () => unknown; webhooks?: () => unknown }) {
  fetchMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.includes("/settings/retention")) return over.retention ? over.retention() : json(RET);
    if (u.includes("/webhooks")) return over.webhooks ? over.webhooks() : json({ endpoints: [], canManage: false });
    if (u.includes("/audit")) return json({ rows: [], more: false });
    if (u.includes("/vocabulary")) return json({ terms: [], canManage: false });
    if (u.includes("/erasure")) return json({ unfinished: [] });
    return json({});
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("Protection settings reads that are cut off", () => {
  it("retention: says it could not load, with Try again", async () => {
    serve({ retention: cutOff });
    render(<ProtectionSettings />);
    expect((await screen.findByText(/Couldn.t load the retention setting/)).textContent).toContain("Try again");
  });

  it.each([
    ["cut off", cutOff],
    ["refused", () => ({ ok: false, status: 500, json: async () => ({}) })],
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
  ] as Array<[string, () => unknown]>)("webhooks %s: says it could not load instead of Loading…, and Try again reads it again", async (_l, answer) => {
    let n = 0;
    serve({ webhooks: () => (++n === 1 ? answer() : json({ endpoints: [], canManage: false, configured: true })) });
    render(<ProtectionSettings />);
    const line = await screen.findByText(/Couldn.t load webhooks/);
    fireEvent.click(line.querySelector("button")!);
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load webhooks/)).toBeNull());
    expect(n).toBe(2);
  });
});
