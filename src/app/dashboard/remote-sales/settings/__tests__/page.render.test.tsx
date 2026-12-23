// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// Remote Sales → Settings (C8, 2026-12-24): a Remote-Sales-only account's only way to its password and two-factor sign-in;
// a manager or admin also sets the team's quota target and score visibility. Panels are the shared ones, stubbed here.
const st = vi.hoisted(() => ({ leads: false as boolean | "unknown" | null }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useRemoteLeadState: () => st.leads }));
vi.mock("@/components/settings/ChangePasswordPanel", () => ({ ChangePasswordPanel: () => <p>PASSWORD</p> }));
vi.mock("@/components/settings/TwoFactorPanel", () => ({ TwoFactorPanel: () => <p>TWO FACTOR</p> }));
vi.mock("@/components/settings/LearningModePanel", () => ({ LearningModePanel: () => <p>LEARNING</p> }));
vi.mock("@/components/settings/ExperienceModePanel", () => ({ ExperienceModePanel: () => <p>EXPERIENCE</p> }));
vi.mock("@/components/sales-coach/QuotaTargetPanel", () => ({ QuotaTargetPanel: () => <p>QUOTA</p> }));
vi.mock("@/components/sales-coach/ScoreVisibilityPanel", () => ({ ScoreVisibilityPanel: () => <p>VISIBILITY</p> }));
vi.mock("@/components/sales-coach/CoachingSourceEditors", () => ({ ProductEditor: () => <p>PRODUCT</p>, CorpusEditor: () => <p>METHODOLOGY</p> }));
vi.mock("@/components/settings/ThemePanel", () => ({ ThemePanel: () => <p>THEME</p> }));
vi.mock("@/components/settings/ProfilePanel", () => ({ ProfilePanel: () => <p>PROFILE</p> }));
vi.mock("@/components/settings/NotificationMutesPanel", () => ({ NotificationMutesPanel: () => <p>MUTES</p> }));
vi.mock("@/components/settings/CompanyBasicsPanel", () => ({ CompanyBasicsPanel: () => <p>COMPANY</p> }));

import RemoteSalesSettingsPage from "../page";

afterEach(cleanup);

describe("Remote Sales settings", () => {
  it("everyone gets their password, two-factor sign-in, learning and experience mode", () => {
    for (const who of [false, true, "unknown", null] as const) {
      st.leads = who;
      render(<RemoteSalesSettingsPage />);
      for (const t of ["PROFILE", "THEME", "PASSWORD", "TWO FACTOR", "LEARNING", "EXPERIENCE", "MUTES"]) expect(screen.getByText(t)).toBeTruthy();
      cleanup();
    }
  });
  it("only a manager or admin gets the team's quota target and score visibility", () => {
    st.leads = true;
    render(<RemoteSalesSettingsPage />);
    expect(screen.getByText("COMPANY")).toBeTruthy();
    expect(screen.getByText("QUOTA")).toBeTruthy();
    expect(screen.getByText("VISIBILITY")).toBeTruthy();
    expect(screen.getByText("PRODUCT")).toBeTruthy();
    expect(screen.getByText("METHODOLOGY")).toBeTruthy();
    cleanup();
    for (const who of [false, "unknown", null] as const) {
      st.leads = who;
      render(<RemoteSalesSettingsPage />);
      expect(screen.queryByText("COMPANY")).toBeNull();
      expect(screen.queryByText("QUOTA")).toBeNull();
      expect(screen.queryByText("VISIBILITY")).toBeNull();
      expect(screen.queryByText("PRODUCT")).toBeNull();
      cleanup();
    }
  });
});
