// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/** Settings → Protection, the retention panel after D14 (decided 2026-11-23: 90 days by default). */
const fetchMock = vi.fn();
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const BASE = { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true };

function serve(retention: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => {
    if (String(url).includes("/settings/retention")) return json(retention);
    if (String(url).includes("/audit")) return json({ rows: [], more: false });
    if (String(url).includes("/vocabulary")) return json({ terms: [], canManage: false });
    if (String(url).includes("/erasure")) return json({ unfinished: [] });
    if (String(url).includes("/webhooks")) return json({ endpoints: [], canManage: false });
    return json({});
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("retention on the Protection screen", () => {
  it("with no setting, says audio is kept 90 days — the standard setting", async () => {
    serve({ ...BASE, keepLastPerRep: null });
    render(<ProtectionSettings />);
    expect(await screen.findByText(/audio is kept for/i)).toBeTruthy();
    expect(screen.getByText("90")).toBeTruthy();
    expect(screen.getByText(/the standard setting/i)).toBeTruthy();
  });

  it("D14 revised 2026-12-08: with no setting and the keep-all default, says every recording's audio is kept", async () => {
    serve({ ...BASE, defaultDays: null, keepLastPerRep: 7 });
    render(<ProtectionSettings />);
    expect(await screen.findByRole("button", { name: "Use the standard: keep everything" })).toBeTruthy();
    cleanup();
    serve({ ...BASE, defaultDays: null, keepLastPerRep: null });
    render(<ProtectionSettings />);
    expect(await screen.findByText(/every recording's audio is kept/i)).toBeTruthy();
    expect(screen.queryByText(/audio is kept for/i)).toBeNull();
  });

  it("with a company setting, says the last N per rep", async () => {
    serve({ ...BASE, isDefault: false, keepLastPerRep: 40 });
    render(<ProtectionSettings />);
    expect(await screen.findByText(/keep each rep.s last/i)).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
  });

  it("moving from the 90-day default to a count warns that recent audio can go — it can't be undone", async () => {
    serve({ ...BASE, keepLastPerRep: null });
    render(<ProtectionSettings />);
    const box = (await screen.findByLabelText(/keep the last/i)) as HTMLInputElement;
    expect(box.value).toBe("20"); // the box starts at 20; nothing changes until Save
    expect(screen.getByText(/can.t be undone/i)).toBeTruthy();
    fireEvent.change(box, { target: { value: "50" } });
    expect(screen.getByText(/however recent/i)).toBeTruthy();
  });

  it("offers 'Use the standard 90 days' only when a company has its own count, and sends useDefault", async () => {
    serve({ ...BASE, isDefault: false, keepLastPerRep: 40 });
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: /use the standard 90 days/i }));
    await new Promise((r) => setTimeout(r, 0));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put![1].body))).toEqual({ useDefault: true });
  });

  it("does not offer it when the company is already on the standard", async () => {
    serve({ ...BASE, keepLastPerRep: null });
    render(<ProtectionSettings />);
    await screen.findByText(/audio is kept for/i);
    expect(screen.queryByRole("button", { name: /use the standard/i })).toBeNull();
  });
});

