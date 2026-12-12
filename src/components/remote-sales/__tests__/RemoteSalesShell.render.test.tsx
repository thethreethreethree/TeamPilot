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
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => manager,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { RemoteSalesShell } from "../RemoteSalesShell";

const tabs = () => screen.getAllByRole("link").map((a) => a.textContent);
afterEach(cleanup);

describe("RemoteSalesShell tabs", () => {
  it("a rep in Macro Mode sees Today, Pipeline and Recordings only", () => {
    macro = true;
    manager = false;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings"]); // founder edits 2026-11-30 (E5) and 2026-12-01 (M2: no Calls tab)
  });

  it("a manager in Macro Mode sees the same (their team section is on Pipeline)", () => {
    macro = true;
    manager = true;
    render(<RemoteSalesShell>x</RemoteSalesShell>);
    expect(tabs()).toEqual(["Today", "Pipeline", "Recordings"]); // founder edits 2026-11-30 (E5) and 2026-12-01 (M2: no Calls tab)
  });

  it("with Macro Mode off (or still loading), the full module — Pipeline included", () => {
    manager = false;
    for (const m of [false, null]) {
      macro = m;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      expect(tabs()).toEqual(["Calls", "Recordings", "Pipeline", "Accounts", "Assistant", "Engage", "Scoreboard", "Search", "Library", "Documents", "Training"]); // 2026-12-01 (M1): Recordings
      cleanup();
    }
  });

  it("the Macro Mode switch is in the header on every page, in both modes (team feedback 2026-12-01, V3)", () => {
    for (const m of [true, false]) {
      macro = m;
      render(<RemoteSalesShell>x</RemoteSalesShell>);
      const sw = screen.getByRole("switch", { name: "Macro Mode" });
      expect(sw.getAttribute("aria-checked")).toBe(String(m));
      expect(sw.closest("header")).toBeTruthy();
      cleanup();
    }
  });
});
