// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ProtectionSettings } from "../ProtectionSettings";

/** Settings → Protection → erasure (0322): reps' day plans that mention the customer are listed (rep + day, no words)
 *  and sent with the erase, even when the customer is on no call. */
const fetchMock = vi.fn();
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const posts: Array<Record<string, unknown>> = [];
beforeEach(() => {
  posts.length = 0;
  vi.clearAllMocks();
  fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if (String(url).endsWith("/remote/erasure") && init?.method === "POST") {
      const b = JSON.parse(init.body!) as Record<string, unknown>;
      posts.push(b);
      if (b.action === "find") return json({ hint: "client B•••", capped: false, matches: [], dayPlans: [{ id: 7, repName: "Dana Rep", day: "2026-11-20" }] });
      return json({ erased: 0, plansErased: 1, hint: "client B•••" });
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

describe("erasure and day plans", () => {
  it("searching by client name says a shorter form must be searched too", async () => {
    render(<ProtectionSettings />);
    fireEvent.change(await screen.findByLabelText("Find by"), { target: { value: "client_label" } });
    expect(screen.getByText(/a shorter form .* is found only by searching it too/)).toBeTruthy();
  });
  it("a customer only in a day plan: listed by rep and day, and erased", async () => {
    render(<ProtectionSettings />);
    const input = await screen.findByPlaceholderText("(555) 010-0123");
    fireEvent.change(input, { target: { value: "Betty Ross" } });
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    expect(await screen.findByText(/1 rep day plan mention client B/)).toBeTruthy();
    expect(screen.getByText(/Dana Rep.s day plan/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Erase 1 selected…" }));
    fireEvent.click(screen.getByRole("button", { name: "Erase 1" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ action: "erase", sessionIds: [], dayPlanIds: [7] }));
    expect(await screen.findByText(/removed them from 1 day plan/)).toBeTruthy();
  });
});

describe("erasure and pipeline prospects (0323)", () => {
  it("prospects are listed by name, can be unticked, and are sent with the erase", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (String(url).endsWith("/remote/erasure") && init?.method === "POST") {
        const b = JSON.parse(init.body!) as Record<string, unknown>;
        posts.push(b);
        if (b.action === "find")
          return json({
            hint: "client B•••",
            capped: false,
            matches: [],
            dayPlans: [],
            prospects: [
              { id: "p1", repName: "Dana Rep", name: "Betty Ross", organization: "Ross Bakery" },
              { id: "p2", repName: "Dana Rep", name: "Sam Lee", organization: "Betty Ross Holdings" },
            ],
          });
        return json({ erased: 0, plansErased: 0, prospectsErased: 1, hint: "client B•••" });
      }
      if (String(url).includes("/settings/retention")) return json({ isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (String(url).includes("/audit")) return json({ rows: [], more: false });
      if (String(url).includes("/erasure")) return json({ unfinished: [] });
      if (String(url).includes("/vocabulary")) return json({ terms: [], canManage: false });
      if (String(url).includes("/webhooks")) return json({ endpoints: [], canManage: false });
      return json({});
    });
    render(<ProtectionSettings />);
    fireEvent.change(await screen.findByPlaceholderText("(555) 010-0123"), { target: { value: "Betty Ross" } });
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    expect(await screen.findByText(/2 pipeline prospects mention client B/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Erase the prospect Sam Lee" })); // someone else
    fireEvent.click(screen.getByRole("button", { name: "Erase 1 selected…" }));
    fireEvent.click(screen.getByRole("button", { name: "Erase 1" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ action: "erase", sessionIds: [], dayPlanIds: [], prospectIds: ["p1"] }));
    expect(await screen.findByText(/removed them from 1 pipeline prospect/)).toBeTruthy();
  });
});

describe("erasure and AI briefs that name the customer (0456)", () => {
  const mockFind = (findBody: Record<string, unknown>, eraseBody: Record<string, unknown>) =>
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (String(url).endsWith("/remote/erasure") && init?.method === "POST") {
        const b = JSON.parse(init.body!) as Record<string, unknown>;
        posts.push(b);
        return json(b.action === "find" ? findBody : eraseBody);
      }
      if (String(url).includes("/settings/retention")) return json({ isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
      if (String(url).includes("/audit")) return json({ rows: [], more: false });
      if (String(url).includes("/erasure")) return json({ unfinished: [] });
      if (String(url).includes("/vocabulary")) return json({ terms: [], canManage: false });
      if (String(url).includes("/webhooks")) return json({ endpoints: [], canManage: false });
      return json({});
    });

  it("a customer named only in briefs: the briefs are listed by deal or account, counted, and erasing is possible", async () => {
    mockFind(
      { hint: "client B•••", capped: false, matches: [], briefs: [{ entity: "deal", name: "Ross renovation" }, { entity: "account", name: "Ross Plumbing" }, { entity: "deal_note", name: "Ross renovation" }, { entity: "contact_note", name: "Betty" }] },
      { erased: 0, briefsErased: 4, hint: "client B•••" },
    );
    render(<ProtectionSettings />);
    fireEvent.change(await screen.findByPlaceholderText("(555) 010-0123"), { target: { value: "Betty Ross" } });
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    expect(await screen.findByText(/4 AI briefs or notes name client B/)).toBeTruthy();
    expect(screen.getByText("Deal brief: Ross renovation")).toBeTruthy();
    expect(screen.getByText("Account brief: Ross Plumbing")).toBeTruthy();
    // 0464: notes that name the customer are listed beside the briefs, by what they're on.
    expect(screen.getByText("Note on deal: Ross renovation")).toBeTruthy();
    expect(screen.getByText("Note on contact: Betty")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Erase 4 selected…" }));
    expect(screen.getByText(/remove 4 AI briefs or notes naming them/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Erase 4" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ action: "erase", sessionIds: [] }));
    expect(await screen.findByText(/removed 4 AI briefs or notes that named them/)).toBeTruthy();
  });

  it("no briefs and nothing else: the empty answer names briefs too, and there is no Erase button", async () => {
    mockFind({ hint: "client B•••", capped: false, matches: [], briefs: [] }, {});
    render(<ProtectionSettings />);
    fireEvent.change(await screen.findByPlaceholderText("(555) 010-0123"), { target: { value: "Betty Ross" } });
    fireEvent.click(screen.getByRole("button", { name: "Find calls" }));
    expect(await screen.findByText(/No calls, day plans, pipeline prospects, contacts, accounts, AI briefs or notes mention client B/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /selected…/ })).toBeNull();
  });
});
