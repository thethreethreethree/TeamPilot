// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 27 (D3), the sweep beyond CallNotes and ShareWithColleague. After a write with no answer each panel
 * reads its list again; the connection is usually still down, so that read fails too. Before, the failed read replaced
 * the panel (or emptied the list), so the "may have gone through" line, the typed text, or the list to check vanished.
 * Each case: the write gets no answer, the re-read fails, and the line, the text and the last list all stay on screen.
 * Supervisor B2: competitions and market trackers now read their list again on no answer.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { ShareWithCustomer } from "../ShareWithCustomer";
import { TopicSections } from "../TopicSections";
import { EngageTemplates } from "../EngageTemplates";
import { FeatureRequests } from "../FeatureRequests";
import { RemoteEngage } from "../RemoteEngage";
import { RemoteAccounts } from "../RemoteAccounts";
import { RemoteCompetition } from "../RemoteCompetition";
import { MarketView } from "../MarketView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
const down = () => Promise.reject(new TypeError("Failed to fetch"));
const isWrite = (init?: RequestInit) => !!init?.method && init.method !== "GET";

describe("a write with no answer whose re-read also fails", () => {
  it("Share with the customer keeps its links and says the link may have been made", async () => {
    const at = "2099-01-01T00:00:00Z";
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (isWrite(init)) return down();
      reads++;
      return reads === 1
        ? ok({ enabled: true, offMessage: null, origin: "https://x", links: [{ id: "l1", kind: "link", clip: null, expiresAt: at, revokedAt: null, createdAt: at, views: 2, lastViewedAt: null }] })
        : down();
    }));
    render(<ShareWithCustomer sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Make a link" }));
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    expect(screen.getByText("opened 2 times")).toBeTruthy();
    expect(await screen.findByText(/last refresh of the links did not finish/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this call.s share links/)).toBeNull();
  });

  it("Topic sections keeps the panel and says the call may have been split already", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (isWrite(init)) return down();
      reads++;
      return reads === 1 ? ok({ sections: null, hasTranscript: true }) : down();
    }));
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/may have been split already/)).toBeTruthy();
    // The split line carries its own Try again, so the refresh line stands aside: one Try again, not two (review round 40).
    expect(screen.queryByText(/last refresh of the topic sections did not finish/)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Try again/ })).toHaveLength(1);
    expect(screen.queryByText(/Couldn.t load this call.s topic sections/)).toBeNull();
  });

  it("Templates keeps the open draft and the line", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (isWrite(init)) return down();
      if (u.includes("/booking-link")) return ok({ url: null });
      reads++;
      return reads === 1 ? ok({ templates: [] }) : down();
    }));
    render(<EngageTemplates isManager={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "New snippet" }));
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Sign-off" } });
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, talk soon" } });
    // The booking link above has its own Save; the editor's is the last one.
    fireEvent.click(screen.getAllByRole("button", { name: "Save" }).at(-1)!);
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/may have been saved, and the list could not be read again/)).toBeTruthy();
    expect((screen.getByLabelText("Template text") as HTMLTextAreaElement).value).toBe("Thanks, talk soon");
    expect(await screen.findByText(/last refresh of the templates did not finish/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the templates/)).toBeNull();
  });

  it("Feature requests keeps the suggestions below, the typed title and the line", async () => {
    let listReads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (isWrite(init)) return down();
      if (u.includes("/suggested")) {
        return ok({ available: true, calls: 3, suggestions: [{ sessionId: "c1", seq: 2, t: 30, text: "Does it sync with Outlook?", category: "integration", label: "Acme", startedAt: "2026-12-01T10:00:00Z" }] });
      }
      listReads++;
      return listReads === 1 ? ok({ available: true, days: 90, erased: 0, groups: [{ title: "Spanish menu", calls: 1, count: 1, moments: [] }] }) : down();
    }));
    render(<FeatureRequests />);
    fireEvent.click(await screen.findByRole("button", { name: /Possible requests not flagged yet/ }));
    fireEvent.click(await screen.findByRole("button", { name: "File as a request" }));
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook sync" } });
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    await waitFor(() => expect(listReads).toBe(2));
    // The suggestions read again still list the line, so it offers "File again anyway" (supervisor round 39, broken 2).
    expect(await screen.findByText(/this line is still waiting in the suggestions read just now, so the request was probably not filed/)).toBeTruthy();
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("Outlook sync");
    expect(screen.getByText("Spanish menu")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load feature requests/)).toBeNull();
  });

  it("On-demand agents keeps the agents listed and the line", async () => {
    let odReads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (u.includes("/on-demand-agents")) {
        if (isWrite(init)) return down();
        odReads++;
        return odReads === 1 ? ok({ agents: [{ id: "a1", name: "Risks raised", instruction: "List every risk the customer raised." }] }) : down();
      }
      if (u.includes("/api/team")) return ok({ members: [] });
      if (u.includes("/agents")) return ok({ agents: [], runs: [] });
      if (u.includes("/trackers")) return ok({ trackers: [] });
      if (u.includes("/prospects")) return ok({ prospects: [] });
      return ok({ items: [], outcomes: [], viewerId: "me" });
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.change(await screen.findByLabelText("On-demand agent name"), { target: { value: "Next steps" } });
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "List the next steps both sides agreed." } });
    fireEvent.click(screen.getByRole("button", { name: "Add on-demand agent" }));
    await waitFor(() => expect(odReads).toBe(2));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    expect(screen.getByText("Risks raised")).toBeTruthy();
    // The failed re-read's line can land a render after the second read (full check 1254 under load).
    expect(await screen.findByText(/last refresh of the on-demand agents did not finish/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load on-demand agents/)).toBeNull();
  });

  it("Accounts keeps the saved tabs and says they may be out of date", async () => {
    let viewReads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (u.includes("/account-views")) {
        if (isWrite(init)) return down();
        viewReads++;
        return viewReads === 1 ? ok({ views: [{ name: "Quiet ones", filters: { quietDays: 30 } }] }) : down();
      }
      return ok({ accounts: [], capped: false });
    }));
    render(<RemoteAccounts />);
    expect(await screen.findByRole("button", { name: "Quiet ones" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Tab name"), { target: { value: "Big wins" } });
    fireEvent.click(screen.getByRole("button", { name: "Save tab" }));
    await waitFor(() => expect(viewReads).toBe(2));
    expect(await screen.findByText(/may have gone through.*could not be read again just now/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Quiet ones" })).toBeTruthy();
    expect((screen.getByLabelText("Tab name") as HTMLInputElement).value).toBe("Big wins");
  });
});

describe("supervisor B2: a write with no answer reads the list again", () => {
  it("Competition: the list is read again and the form stays", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (isWrite(init)) return down();
      reads++;
      return ok({ competitions: [], isManager: true, names: {}, people: [], meId: "me" });
    }));
    render(<RemoteCompetition />);
    fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
    fireEvent.change(screen.getByPlaceholderText("December sprint"), { target: { value: "Q1 push" } });
    fireEvent.click(screen.getByRole("button", { name: /Start|Set it up/ }));
    // Cross-exam round 37: the read worked and does not show it, so the line says so and offers Start again anyway.
    expect(await screen.findByText(/this competition is not in the list read again, so it was probably not set up/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect((screen.getByPlaceholderText("December sprint") as HTMLInputElement).value).toBe("Q1 push");
  });

  it("Market: a tracker that turns out to exist reads as Tracking; one that is not found keeps the line", async () => {
    const MARKET = { calls: 10, withIntel: 9, closed: 0, winRate: null, competitors: [], topics: [{ name: "internet speed", calls: 7 }, { name: "price", calls: 3 }] };
    const writes: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (u === "/api/coach/remote/trackers") {
        if (isWrite(init)) {
          const b = JSON.parse(String(init!.body)) as { name?: string; action?: string };
          writes.push(b);
          return b.action === "scan" ? ok({ ok: true }) : down();
        }
        return ok({ trackers: [{ name: "Internet Speed" }] });
      }
      if (u.includes("/market/topic-groups")) return ok({ canManage: false, groups: [] });
      return ok(MARKET);
    }));
    render(<MarketView module="remote_sales" />);
    fireEvent.click(await screen.findByRole("button", { name: "Track internet speed" }));
    expect(await screen.findByText("Tracking ✓")).toBeTruthy();
    await waitFor(() => expect(writes).toContainEqual({ action: "scan" }));
    fireEvent.click(screen.getByRole("button", { name: "Track price" }));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
  });
});
