// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Which tabs Remote Sales shows (MACRO-MODE-SPEC). A rep in Macro Mode gets the simplified system only; a manager's
 * flow "will not change" except for the pipeline — first read as "a manager keeps every tab"; the founder corrected it
 * on 2026-11-25 ("PDF screens + team section"): in Macro Mode everyone has Today, Pipeline, Calls.
 */
let macro: boolean | null = false;
let manager = false;
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/remote-sales" }));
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

  it("a manager in Coaching (Macro Mode off, or still loading) keeps the full module", () => {
    manager = true;
    for (const m of [false, null]) {
      macro = m;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      expect(tabs()).toEqual(["Calls", "Recordings", "Pipeline", "Accounts", "Assistant", "Engage", "Scoreboard", "Competition", "Coaching", "Search", "Library", "Documents", "Trackers", "Market", "Training"]);
      cleanup();
    }
  });

  it("a rep in Coaching sees the six Coaching tabs; everything else is hidden, not deleted (2026-12-13 revision)", () => {
    manager = false;
    shownFeatures = [];
    for (const m of [false, null]) {
      macro = m;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      expect(tabs()).toEqual(["Profile", "Recordings", "Library", "Objections", "Role-play", "Leaderboard"]);
      cleanup();
    }
  });

  it("a feature the company shows again joins a rep's Coaching tabs, and never their Action tabs", () => {
    manager = false;
    shownFeatures = ["accounts", "search"];
    macro = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Profile", "Recordings", "Library", "Objections", "Role-play", "Leaderboard", "Accounts", "Search"]);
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
