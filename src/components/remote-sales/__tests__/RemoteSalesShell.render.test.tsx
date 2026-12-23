// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Which tabs Remote Sales shows (MACRO-MODE-SPEC). A rep in Macro Mode gets the simplified system only; a manager's
 * flow "will not change" except for the pipeline — first read as "a manager keeps every tab"; the founder corrected it
 * on 2026-11-25 ("PDF screens + team section"): in Macro Mode everyone has Today, Pipeline, Calls.
 */
let macro: boolean | null = false;
let manager: boolean | "unknown" | null = false;
let path = "/dashboard/remote-sales";
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push: () => {}, replace: () => {} }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro }) }));
// Live mode, so a role still being read holds the bar (in demo mode there is no role to wait for).
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true, createClient: () => ({}) }));
// The bell is covered by RemoteSalesShell.bell.render.test.tsx; here it would open a live channel.
vi.mock("@/components/sales-coach/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("@/components/learning/LearningModeFab", () => ({ LearningModeFab: () => <p>LEARNING FAB</p> }));
let shownFeatures: string[] = [];
vi.mock("@/lib/hooks/useRepFeatures", () => ({ useRepFeatures: () => shownFeatures }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useRemoteLeadState: () => manager,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { RemoteSalesShell } from "../RemoteSalesShell";

// The tabs and People; the header's Settings icon (2026-12-24) is everyone's and has its own test.
const tabs = () =>
  screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-label") !== "Settings")
    .map((a) => a.textContent);
afterEach(cleanup);

describe("RemoteSalesShell tabs", () => {
  it("a rep in Macro Mode sees Today, Pipeline, Recordings and Competition only", () => {
    macro = true;
    manager = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings", "Competition"]); // founder edits 2026-11-30 (E5) and 2026-12-01 (M2: no Calls tab)
  });

  it("a role that could not be read gets the rep's tabs, not Team or People (C4/C5, 2026-12-24)", () => {
    macro = true;
    manager = "unknown";
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings", "Competition"]);
  });

  it("a manager in Macro Mode sees the same, with Team first and People in the header (Moses's revisions, 2026-12-23)", () => {
    macro = true;
    manager = true;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["People", "Team", "Today", "Pipeline", "Recordings", "Competition"]);
    expect(screen.getByRole("link", { name: "Team" }).getAttribute("href")).toBe("/dashboard/remote-sales/team");
    expect(screen.getByRole("link", { name: /people/i }).getAttribute("href")).toBe("/dashboard/remote-sales/people");
  });

  it("Coaching is the reps' tabs for a manager too, after Team, with the rest of the module under More, collapsed by default", () => {
    manager = true;
    macro = false;
    shownFeatures = [];
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["People", "Team", "Profile", "Training", "Library", "Leaderboard"]);
    const more = screen.getByRole("button", { name: /more/i });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    // Nothing deleted: every other section of a manager's module, each once, Calls asking for itself.
    expect(tabs()).toEqual(["People", "Team", "Profile", "Training", "Library", "Leaderboard", "Calls", "Pipeline", "Accounts", "Assistant", "Engage", "Competition", "Coaching", "Search", "Documents", "Trackers", "Market"]);
    expect(screen.getByRole("link", { name: "Calls" }).getAttribute("href")).toBe("/dashboard/remote-sales?view=calls");
    fireEvent.click(more);
    expect(tabs()).toHaveLength(6);
  });

  it("on a page under More, More stays collapsed and names where you are", () => {
    manager = true;
    macro = false;
    path = "/dashboard/remote-sales/pipeline";
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toHaveLength(6);
    expect(screen.getByRole("button", { name: /more · pipeline/i }).getAttribute("aria-expanded")).toBe("false");
    path = "/dashboard/remote-sales";
  });

  it("Training is current on Recordings, Objections, Role-play and a call page, and shows its three tabs only there (2026-12-20)", () => {
    manager = false;
    macro = false;
    for (const [where, current] of [
      ["/dashboard/remote-sales/recordings", "Recordings"],
      ["/dashboard/remote-sales/calls/abc", "Recordings"],
      ["/dashboard/remote-sales/objections", "Objections"],
      ["/dashboard/remote-sales/training", "Role-play"],
      ["/dashboard/remote-sales/practice/x", "Role-play"],
    ] as const) {
      path = where;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      expect(screen.getByRole("link", { name: "Training" }).getAttribute("aria-current")).toBe("page");
      const sub = screen.getByRole("navigation", { name: "Training sections" });
      expect([...sub.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Recordings", "Objections", "Role-play"]);
      expect(sub.querySelector('[aria-current="page"]')!.textContent).toBe(current);
      cleanup();
    }
    path = "/dashboard/remote-sales/profile";
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(screen.queryByRole("navigation", { name: "Training sections" })).toBeNull();
    expect(screen.getByRole("link", { name: "Training" }).getAttribute("aria-current")).toBeNull();
    path = "/dashboard/remote-sales";
  });

  it("while the saved mode is loading there are no tabs, so the bar never switches modes (the 2026-12-16 'reverts' report)", () => {
    for (const m of [true, false]) {
      manager = m;
      macro = null;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      expect(screen.queryAllByRole("link")).toHaveLength(0);
      expect(screen.queryByRole("button", { name: /more/i })).toBeNull();
      cleanup();
    }
    // Nor while the role is being read: a manager's Team tab must not appear a moment after the rest (2026-12-23).
    manager = null;
    macro = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    cleanup();
  });

  it("a rep in Coaching sees the six Coaching tabs and no More; everything else is hidden, not deleted (2026-12-13 revision)", () => {
    manager = false;
    shownFeatures = [];
    macro = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Profile", "Training", "Library", "Leaderboard"]);
    expect(screen.queryByRole("button", { name: /more/i })).toBeNull();
  });

  it("a feature the company shows again joins a rep's Coaching tabs, and never their Action tabs", () => {
    manager = false;
    shownFeatures = ["accounts", "search"];
    macro = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Profile", "Training", "Library", "Leaderboard", "Accounts", "Search"]);
    cleanup();
    macro = true;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings", "Competition"]);
    shownFeatures = [];
  });

  it("the Coaching / Action switch is in the header on every page, in both modes (team feedback 2026-12-01, V3)", () => {
    for (const m of [true, false]) {
      macro = m;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      const action = screen.getByRole("button", { name: /action/i });
      expect(action.getAttribute("aria-pressed")).toBe(String(m));
      expect(screen.getByRole("button", { name: /coaching/i }).getAttribute("aria-pressed")).toBe(String(!m));
      expect(action.closest("header")).toBeTruthy();
      cleanup();
    }
  });
});

// A Remote-Sales-only account (0586, Moses 2026-12-23: "make sure the side bar isnt there"): the shell covers the window,
// so the hub sidebar behind it is never seen, and it carries the sign-out that sidebar held. An unlocked account keeps
// today's frame and has no sign-out here (the sidebar's is on screen).
describe("RemoteSalesShell for a locked account", () => {
  it("covers the window and has sign-out when locked; neither when not", () => {
    manager = false;
    macro = false;
    const { container } = render(<RemoteSalesShell locked>x</RemoteSalesShell>);
    expect((container.firstElementChild as HTMLElement).className).toContain("fixed inset-0");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    // Its own Learning Mode button: the dashboard's sits under the covering shell (round 2, 2026-12-24).
    expect(screen.getByText("LEARNING FAB")).toBeTruthy();
    cleanup();
    const open = render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect((open.container.firstElementChild as HTMLElement).className).not.toContain("fixed");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(screen.queryByText("LEARNING FAB")).toBeNull();
  });

  // A Sales-Coach-only account is locked here too (2026-12-24): the hub sidebar's links all bounced it back, so the
  // shell carries the way back to Sales Coach. Only when the layout passes it.
  it("everyone gets Settings once the role is read, where a locked account changes its password (C8, 2026-12-24)", () => {
    macro = false;
    for (const who of [false, true, "unknown"] as const) {
      manager = who;
      render(<RemoteSalesShell locked>x</RemoteSalesShell>);
      expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/dashboard/remote-sales/settings");
      cleanup();
    }
    manager = null;
    render(<RemoteSalesShell locked>x</RemoteSalesShell>);
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  });

  it("carries the way back to Sales Coach only when given one", () => {
    manager = false;
    macro = false;
    render(
      <RemoteSalesShell locked backTo={{ href: "/dashboard/sales-coach", label: "Sales Coach" }}>
        x
      </RemoteSalesShell>,
    );
    expect(screen.getByRole("link", { name: "Back to Sales Coach" }).getAttribute("href")).toBe("/dashboard/sales-coach");
    cleanup();
    render(<RemoteSalesShell locked>x</RemoteSalesShell>);
    expect(screen.queryByRole("link", { name: /Back to/ })).toBeNull();
  });
});
