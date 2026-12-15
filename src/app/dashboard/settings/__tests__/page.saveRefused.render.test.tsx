// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Audit 2026-12-15: a refused save shows the server's sentence (which names the field and keeps a reason the route
 * wrote), not the raw zod wording from the issues list.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true, createClient: () => ({}) }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
for (const p of ["LlmConnectionPanel", "ChangePasswordPanel", "TwoFactorPanel", "CoachTogglePanel", "LearningModePanel", "ExperienceModePanel", "AvatarCustomizationPanel", "ProfilePanel", "ThemePanel", "NotificationMutesPanel"]) {
  vi.doMock(`@/components/settings/${p}`, () => ({ [p]: () => null }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Settings save refused", () => {
  it("shows the server's sentence, not the raw zod wording", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return new Response(
          JSON.stringify({ error: "Name is too long (200 characters at most).", issues: [{ path: "name", message: "Too big: expected string to have <=200 characters" }] }),
          { status: 400 },
        );
      }
      return new Response(JSON.stringify({
        company: { id: "c1", name: "Co", industry: null, size: null, stage: null, goals: null, timezone: "UTC", llm_provider_preference: null, ai_guidance_enabled: false, ai_guidance_unlock_at: null, ai_guidance_enabled_at: null, updated_at: "2026-12-01T00:00:00Z" },
        canEdit: true,
        llm: { preference: null, activeProvider: "deepseek", activeReason: "default" },
      }));
    }));
    const { default: SettingsPage } = await import("../page");
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Save changes/ }));
    expect(await screen.findByText("Name is too long (200 characters at most).")).toBeTruthy();
    expect(screen.queryByText(/Too big: expected string/)).toBeNull();
  });
});
