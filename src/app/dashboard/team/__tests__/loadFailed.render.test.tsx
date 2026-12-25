// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** The Team page's failed read said "Refresh to retry", reloading the whole page (2026-12-24 sweep). It has Try again. */
const team = vi.hoisted(() => ({ answers: [] as Array<"live-error" | "live-data"> }));
vi.mock("@/lib/data/team", () => ({
  fetchTeam: vi.fn(async () => {
    const mode = team.answers.shift() ?? "live-data";
    return mode === "live-error"
      ? { members: [], invitations: [], mode }
      : { members: [{ id: "u1", fullName: "Dana Smith", role: "member", status: "active", removedAt: null, createdAt: "2026-12-01T00:00:00Z" }], invitations: [], mode };
  }),
}));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true, createClient: () => ({}) }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "member" }));
vi.mock("@/components/team/InviteMemberDialog", () => ({ InviteMemberDialog: () => null }));
vi.mock("@/components/team/TeamCsvImport", () => ({ TeamCsvImport: () => null }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/team" }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
import TeamPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Team page — a failed read", () => {
  it("never says to refresh; Try again reads the team again and shows it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    team.answers = ["live-error", "live-data"];
    render(<TeamPage />);
    const line = await screen.findByText(/Couldn.t load the team/);
    expect(line.textContent).not.toMatch(/Refresh/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Dana Smith/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the team/)).toBeNull();
  });
});
