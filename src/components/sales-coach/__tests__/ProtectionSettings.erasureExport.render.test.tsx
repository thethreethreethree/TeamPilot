// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ProtectionSettings } from "../ProtectionSettings";

/** Settings → Protection → a copy of a customer's data (C-SEC-07). Pinned: the copy sends exactly the ticked calls,
 *  prospects, contacts and accounts (an unticked one stays out); the file downloads under the server's name; nothing is
 *  erased; a refusal shows the server's words. */
const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
let exportStatus = 200;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  posts.length = 0;
  exportStatus = 200;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const u = String(url);
    if (init?.method === "POST" && u.includes("/remote/erasure")) {
      const body = JSON.parse(init.body!) as Record<string, unknown>;
      posts.push({ url: u, body });
      if (u.endsWith("/export")) {
        return exportStatus === 200
          ? new Response("{}", { status: 200, headers: { "Content-Disposition": 'attachment; filename="customer-data-2026-12-13.json"' } })
          : json({ error: "Some of those don't mention this customer. Search again and tick from the results." }, exportStatus);
      }
      return json({
        hint: "client B•••", capped: false,
        matches: [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", repName: "Dana Rep", clientLabel: "Betty Ross", channel: "phone", line: "hi" }, { sessionId: "s2", startedAt: "2026-12-02T10:00:00Z", repName: "Dana Rep", clientLabel: "Betty Ross", channel: "video", line: "hello" }],
        dayPlans: [], prospects: [{ id: "p1", repName: "Dana Rep", name: "Betty Ross", organization: null }], contacts: [{ id: "c1", name: "Betty Ross", title: null }], accounts: [], briefs: [],
      });
    }
    if (u.includes("/settings/retention")) return json({ isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (u.includes("/audit")) return json({ rows: [], more: false });
    if (u.includes("/erasure")) return json({ unfinished: [] });
    if (u.includes("/vocabulary")) return json({ terms: [], canManage: false });
    if (u.includes("/webhooks")) return json({ endpoints: [], canManage: false });
    return json({});
  }));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const findBetty = async () => {
  render(<ProtectionSettings />);
  fireEvent.change(await screen.findByLabelText("Find by"), { target: { value: "client_label" } });
  fireEvent.change(screen.getByPlaceholderText("As entered on the call"), { target: { value: "Betty Ross" } });
  fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
  await screen.findByText(/2 calls mention client B/);
};

describe("a copy of a customer's data", () => {
  it("sends only what is ticked, downloads the file, erases nothing", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await findBetty();
    fireEvent.click(screen.getAllByLabelText(/Erase the call of/)[0] as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Download a copy" }));
    expect(await screen.findByText(/Downloaded customer-data-2026-12-13\.json: 1 call with their transcripts/)).toBeTruthy();
    expect(posts.map((p) => p.url)).toEqual(["/api/coach/remote/erasure", "/api/coach/remote/erasure/export"]);
    expect(posts[1]?.body).toEqual({ kind: "client_label", value: "Betty Ross", sessionIds: ["s2"], prospectIds: ["p1"], contactIds: ["c1"], accountIds: [] });
    expect(click).toHaveBeenCalledTimes(1);
    expect(posts.some((p) => p.body.action === "erase")).toBe(false);
  });
  it("a refusal shows the server's words; nothing downloads", async () => {
    exportStatus = 400;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await findBetty();
    fireEvent.click(screen.getByRole("button", { name: "Download a copy" }));
    expect(await screen.findByText(/Some of those don't mention this customer/)).toBeTruthy();
    await waitFor(() => expect(click).not.toHaveBeenCalled());
  });
});
