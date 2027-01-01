// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ProtectionSettings } from "../ProtectionSettings";

/** Supervisor round 68: a refused erase marks which calls held it up (still going on, or ended moments ago). */
const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const M = (id: string, day: string) => ({ sessionId: id, startedAt: `${day}T10:00:00Z`, repName: "Dana Rep", clientLabel: null, channel: "phone", line: null });
beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if (String(url).endsWith("/remote/erasure") && init?.method === "POST") {
      const b = JSON.parse(init.body!) as Record<string, unknown>;
      if (b.action === "find") return json({ hint: "phone ••23", capped: false, matches: [M("s1", "2027-01-02"), M("s2", "2027-01-02"), M("s3", "2027-01-01")] });
      return json({ error: "One of these calls is still going on, marked below. Nothing was erased.", liveCalls: 1, liveCallIds: ["s2"], justEndedIds: ["s3"] }, 409);
    }
    if (String(url).includes("/settings/retention")) return json({ isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (String(url).includes("/audit")) return json({ rows: [], more: false });
    if (String(url).includes("/erasure")) return json({ unfinished: [] });
    if (String(url).includes("/vocabulary")) return json({ terms: [], canManage: false });
    if (String(url).includes("/webhooks")) return json({ endpoints: [], canManage: false });
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("a refused erase marks the calls that held it up", () => {
  it("the live call says still going on, the just-ended one says so, the other is unmarked; a new search clears them", async () => {
    render(<ProtectionSettings />);
    fireEvent.change(await screen.findByPlaceholderText("(555) 010-0123"), { target: { value: "5550100123" } });
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    await screen.findByText(/3 calls mention/);
    fireEvent.click(screen.getByRole("button", { name: "Erase 3 selected…" }));
    fireEvent.click(screen.getByRole("button", { name: "Erase 3" }));
    expect(await screen.findByText("Still going on")).toBeTruthy();
    expect(screen.getByText("Ended less than 6 minutes ago")).toBeTruthy();
    expect(screen.getAllByText(/Still going on|Ended less than 6 minutes ago/)).toHaveLength(2);
    expect(screen.getByText(/Nothing was erased/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    await screen.findByText(/3 calls mention/);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Still going on")).toBeNull();
  });
});
