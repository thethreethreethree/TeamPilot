// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => null }));
vi.mock("@/components/sales-coach/CoachAssessmentBoard", () => ({ CoachAssessmentBoard: ({ module }: { module?: string }) => <p>BOARD {module}</p> }));
vi.mock("@/components/remote-sales/RemoteMacroToggle", () => ({ RemoteMacroToggle: () => null }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), macro: false as boolean | null, leads: true as boolean | "unknown" | null, view: null as string | null }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useRemoteLeadState: () => nav.leads }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: nav.replace, push: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.view ? `view=${nav.view}` : "") }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: nav.macro }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { RemoteCallsHome } from "../RemoteCallsHome";
import { RemoteCallsList } from "../RemoteCallsList";

/**
 * Remote Sales → Calls and Recordings. Pinned 2026-11-23: the list asks for phone/video calls; a failed OR degraded read
 * says so, never an empty list. Founder edits 2026-12-01: Calls is only starting a call (M1), the list and its counts are
 * Recordings, and Macro Mode always opens Today (M2).
 */
const fetchMock = vi.fn();
const ROW = { id: "s1", clientLabel: "Pat Prospect", context: "phone", status: "ended", startedAt: new Date().toISOString(), endedAt: null, audioDurationSeconds: 300, outcome: null, agentName: "Pat Rep" };

beforeEach(() => {
  vi.clearAllMocks();
  nav.macro = false;
  nav.leads = true;
  nav.view = null;
  window.localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("Recordings: the list of calls", () => {
  it("asks for phone/video calls and lists them", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [ROW], isManager: false }) });
    render(<RemoteCallsList heading="Recordings" />);
    expect(await screen.findByText("Pat Prospect")).toBeTruthy();
    expect(fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.includes("sales-session/list"))).toContain("context=remote");
  });
  it("a cut list is said: counts read 'at least' and the list says it shows the newest (review 2026-12-15)", async () => {
    const old = { ...ROW, id: "s0", clientLabel: "Old call", startedAt: "2020-01-01T10:00:00Z", outcome: "sold" };
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [ROW, old], isManager: false, truncated: true }) });
    render(<RemoteCallsList tiles />);
    expect(await screen.findByText("Old call")).toBeTruthy();
    const tiles = screen.getByRole("region", { name: "Remote calls at a glance" });
    expect(tiles.textContent).toContain("Remote calls2+");
    expect(tiles.textContent).toContain("With an outcome1+");
    // The cut is long before this week, so this week's count is whole.
    expect(tiles.textContent).toContain("This week1");
    expect(tiles.textContent).not.toContain("This week1+");
    expect(screen.getByText(/Showing the newest 2 calls/)).toBeTruthy();
  });
  it("a whole list says nothing extra", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [ROW], isManager: false, truncated: false }) });
    render(<RemoteCallsList tiles />);
    await screen.findByText("Pat Prospect");
    expect(screen.getByRole("region", { name: "Remote calls at a glance" }).textContent).toContain("Remote calls1This week");
    expect(screen.queryByText(/Showing the newest/)).toBeNull();
  });
  it("a failed read says so", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    render(<RemoteCallsList />);
    expect(await screen.findByText(/couldn.t load your calls/i)).toBeTruthy();
  });
  it("a degraded read (partial data) is treated as failed, not as the whole list", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [ROW], degraded: true }) });
    render(<RemoteCallsList />);
    expect(await screen.findByText(/couldn.t load your calls/i)).toBeTruthy();
    expect(screen.queryByText("Pat Prospect")).toBeNull();
  });
  it("with the counts (Macro Mode off), the at-a-glance tiles count the same rows", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [ROW], isManager: false }) });
    render(<RemoteCallsList heading="Recordings" tiles />);
    expect(await screen.findByText("Pat Prospect")).toBeTruthy();
    expect(screen.getByLabelText("Remote calls at a glance")).toBeTruthy();
  });
});

describe("Recordings: this week is the calendar week", () => {
  afterEach(() => vi.useRealTimers());
  it("counts a call from Monday and not one from last Sunday", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 9, 0)); // Tuesday morning, local
    const monday = { ...ROW, id: "s-mon", clientLabel: "Monday Call", startedAt: new Date(2026, 11, 14, 10, 0).toISOString() };
    const sunday = { ...ROW, id: "s-sun", clientLabel: "Sunday Call", startedAt: new Date(2026, 11, 13, 18, 0).toISOString() };
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ sessions: [monday, sunday], isManager: false }) });
    render(<RemoteCallsList heading="Recordings" tiles />);
    expect(await screen.findByText("Monday Call")).toBeTruthy();
    const tile = screen.getByText("This week").parentElement!;
    expect(tile.textContent).toBe("This week1");
  });
});

describe("Calls: only starting a call", () => {
  it("a rep opens on Profile in Coaching; a manager or admin opens on Team, their own page (Moses, 2026-12-23)", async () => {
    for (const [leads, to] of [[false, "/dashboard/remote-sales/profile"], [true, "/dashboard/remote-sales/team"]] as const) {
      nav.leads = leads;
      nav.replace.mockClear();
      render(<RemoteCallsHome />);
      expect(nav.replace).toHaveBeenCalledWith(to);
      expect(screen.queryByLabelText("Start a remote call")).toBeNull();
      cleanup();
    }
  });
  it("a rep asking for Calls still goes to Profile (Calls under More is a lead's)", async () => {
    nav.leads = false;
    nav.view = "calls";
    render(<RemoteCallsHome />);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/profile");
  });
  it("a role that could not be read lands on the rep's page, never on Team (C4, 2026-12-24)", async () => {
    nav.leads = "unknown";
    render(<RemoteCallsHome />);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/profile");
    expect(nav.replace).not.toHaveBeenCalledWith("/dashboard/remote-sales/team");
  });
  it("while the role is still loading, nothing flashes and no one is moved", async () => {
    nav.leads = null;
    render(<RemoteCallsHome />);
    expect(nav.replace).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Start a remote call")).toBeNull();
  });
  it("Calls under More (a manager): starting a call, open; the board is the Team tab now (2026-12-23)", async () => {
    for (const macro of [false, true]) {
      nav.macro = macro;
      nav.view = "calls";
      render(<RemoteCallsHome />);
      expect(await screen.findByLabelText("Start a remote call")).toBeTruthy();
      expect(screen.queryByText("BOARD remote_sales")).toBeNull();
      expect(screen.queryByLabelText("Remote calls")).toBeNull();
      expect(nav.replace).not.toHaveBeenCalled();
      cleanup();
    }
  });
  it("Macro Mode on: a rep always opens Today (no Calls tab), every visit; a manager opens Team", async () => {
    nav.macro = true;
    nav.leads = true;
    render(<RemoteCallsHome />);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/team");
    cleanup();
    nav.replace.mockClear();
    nav.leads = false;
    render(<RemoteCallsHome />);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/today");
    cleanup();
    nav.replace.mockClear();
    render(<RemoteCallsHome />);
    expect(nav.replace).toHaveBeenCalledWith("/dashboard/remote-sales/today");
    expect(screen.queryByLabelText("Start a remote call")).toBeNull();
  });
  it("while Macro Mode is loading, nothing flashes", async () => {
    nav.macro = null;
    render(<RemoteCallsHome />);
    expect(screen.queryByLabelText("Start a remote call")).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
