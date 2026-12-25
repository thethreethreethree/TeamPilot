// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** A password reset whose answer was lost may have changed the password without the new one reaching the screen. It used
 *  to read as "Couldn't reset the password", which suggests nothing changed. It now says what may have happened and
 *  that resetting again gives a password to hand over (2026-12-24 sendJson sweep). */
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
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "admin" }));
vi.mock("@/components/team/InviteMemberDialog", () => ({ InviteMemberDialog: () => null }));
vi.mock("@/components/team/TeamCsvImport", () => ({ TeamCsvImport: () => null }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/team" }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
import TeamPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.error.mockReset();
});

async function resetWith(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "POST" && String(u).includes("/api/team/reset-password") ? answer() : new Response(JSON.stringify({}), { status: 200 }))));
  team.answers = ["live-data"];
  render(<TeamPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Reset password for Dana Smith" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
}

describe("Team page: a password reset whose answer was lost", () => {
  it("says the password may have been reset and that resetting again gives one to hand over", async () => {
    await resetWith(async () => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not sure it went through", expect.stringMatching(/may have been reset without showing you the new one\. Reset it again/)));
    expect(toast.error).not.toHaveBeenCalledWith("Couldn't reset the password", expect.anything());
  });
  it("a refusal still says it could not reset, in the route's words", async () => {
    await resetWith(async () => new Response(JSON.stringify({ error: "You can't reset an owner's password." }), { status: 403 }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't reset the password", "You can't reset an owner's password."));
  });
});
