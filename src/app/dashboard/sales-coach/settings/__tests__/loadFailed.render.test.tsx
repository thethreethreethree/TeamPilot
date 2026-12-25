// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * Sales Coach settings say when they could not be read (2026-12-24). Before, a failed read showed the tabs with nothing
 * under them and hid Coaching, so a manager read it as lost access; and the cue voice showed "Follow C.A.R.E" as if it
 * were the saved choice.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard/sales-coach/settings", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/components/auth/SignOutButton", () => ({ SignOutButton: () => null }));
vi.mock("@/components/settings/LearningModePanel", () => ({ LearningModePanel: () => null }));
vi.mock("@/components/settings/ExperienceModePanel", () => ({ ExperienceModePanel: () => null }));
vi.mock("@/components/sales-coach/QuotaTargetPanel", () => ({ QuotaTargetPanel: () => null }));
vi.mock("@/components/sales-coach/ScoreVisibilityPanel", () => ({ ScoreVisibilityPanel: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/sales-coach/VoiceEnrollment", () => ({ VoiceEnrollment: () => null }));
vi.mock("@/components/sales-coach/doorlog/RepGoalPanel", () => ({ RepGoalPanel: () => null }));
vi.mock("@/components/sales-coach/CoachingSourceEditors", () => ({ CorpusEditor: () => null, ProductEditor: () => null }));

import Page from "../page";

const CTX = { account: { fullName: "Max", companyRole: "admin", salesCoachRole: "manager" }, isManager: true, corpus: { loaded: false, words: 0 } };
const VOICE = { salesCoachVoiceId: "v2", careVoiceId: null, effectiveVoiceId: "v2", defaultVoiceId: "v1", voices: [{ id: "v1", name: "Calm" }, { id: "v2", name: "Bright" }] };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Sales Coach settings when a read fails", () => {
  it("a failed settings read says so with Try again, and Try again shows the page", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u) === "/api/coach/sales-session/settings") return ++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(CTX));
      return new Response("{}", { status: 404 });
    }));
    render(<Page />);
    await settle();
    expect(screen.getByText("Couldn't load your Sales Coach settings.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Account/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByRole("button", { name: /Coaching/ })).toBeTruthy();
  });

  it("a failed voice read says so instead of showing a choice that may not be the saved one", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u) === "/api/coach/sales-session/settings") return new Response(JSON.stringify(CTX));
      if (String(u) === "/api/coach/sales-session/voice") throw new TypeError("Failed to fetch");
      return new Response("{}", { status: 404 });
    }));
    render(<Page />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Coaching/ }));
    await settle();
    expect(screen.getByText("Couldn't load the saved cue voice.")).toBeTruthy();
  });

  it("a voice read that works shows the saved voice", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u) === "/api/coach/sales-session/settings") return new Response(JSON.stringify(CTX));
      if (String(u) === "/api/coach/sales-session/voice") return new Response(JSON.stringify(VOICE));
      return new Response("{}", { status: 404 });
    }));
    render(<Page />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Coaching/ }));
    await settle();
    expect(screen.queryByText("Couldn't load the saved cue voice.")).toBeNull();
    expect(screen.getAllByText("Bright").length).toBeGreaterThan(0);
  });
});
