// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Which tabs Remote Sales shows (MACRO-MODE-SPEC). A rep in Macro Mode gets the simplified system only; a manager's
 * flow "will not change" except for the pipeline — first read as "a manager keeps every tab"; the founder corrected it
 * on 2026-11-25 ("PDF screens + team section"): in Macro Mode everyone has Today, Pipeline, Calls.
 */
let macro: boolean | null = false;
let manager = false;
let path = "/dashboard/remote-sales";
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push: () => {}, replace: () => {} }) }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: macro }) }));
let shownFeatures: string[] = [];
vi.mock("@/lib/hooks/useRepFeatures", () => ({ useRepFeatures: () => shownFeatures }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => manager,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { RemoteSalesShell } from "../RemoteSalesShell";

const tabs = () => screen.getAllByRole("link").map((a) => a.textContent);
afterEach(cleanup);

describe("RemoteSalesShell tabs", () => {
  it("a rep in Macro Mode sees Today, Pipeline, Recordings and Competition only", () => {
    macro = true;
    manager = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings", "Competition"]); // founder edits 2026-11-30 (E5) and 2026-12-01 (M2: no Calls tab)
  });

  it("a manager in Macro Mode sees the same (their team section is on Pipeline)", () => {
    macro = true;
    manager = true;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings", "Competition"]); // founder edits 2026-11-30 (E5) and 2026-12-01 (M2: no Calls tab)
  });

  it("Coaching is the six tabs for a manager too, with the rest of the module under More, collapsed by default (founder 2026-12-16)", () => {
    manager = true;
    macro = false;
    shownFeatures = [];
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Profile", "Training", "Library", "Leaderboard"]);
    const more = screen.getByRole("button", { name: /more/i });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    // Nothing deleted: every other section of a manager's module, each once, Calls asking for itself.
    expect(tabs()).toEqual(["Profile", "Training", "Library", "Leaderboard", "Calls", "Pipeline", "Accounts", "Assistant", "Engage", "Competition", "Coaching", "Search", "Documents", "Trackers", "Market"]);
    expect(screen.getByRole("link", { name: "Calls" }).getAttribute("href")).toBe("/dashboard/remote-sales?view=calls");
    fireEvent.click(more);
    expect(tabs()).toHaveLength(4);
  });

  it("on a page under More, More stays collapsed and names where you are", () => {
    manager = true;
    macro = false;
    path = "/dashboard/remote-sales/pipeline";
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toHaveLength(4);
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
