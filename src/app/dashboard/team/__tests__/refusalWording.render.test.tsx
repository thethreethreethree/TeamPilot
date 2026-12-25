// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Sweep 2026-12-25 (cross-exam round 40, survivors 2 and 3): a refusal with no sentence said "Something went wrong — try
 *  again.", which says nothing true. Changing a role and resetting a password now say the server turned it down. */
vi.mock("@/lib/data/team", () => ({
  fetchTeam: vi.fn(async () => ({
    members: [{ id: "u1", fullName: "Dana Smith", role: "Member", status: "active", removedAt: null, createdAt: "2026-12-01T00:00:00Z" }],
    invitations: [],
    mode: "live-data",
  })),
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

const PLAIN = "The server turned this down without saying why. Try again in a moment.";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.error.mockReset();
});
const refuseOn = (path: string) =>
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) =>
    init?.method === "POST" && String(u).includes(path) ? new Response("", { status: 400 }) : new Response("{}", { status: 200 })));

describe("Team page: a refusal with no sentence", () => {
  it("changing a role says the server turned it down", async () => {
    refuseOn("/api/team/set-role");
    render(<TeamPage />);
    fireEvent.change(await screen.findByLabelText("Set org role for Dana Smith"), { target: { value: "Manager" } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't change the role", PLAIN));
  });

  it("resetting a password says the server turned it down", async () => {
    refuseOn("/api/team/reset-password");
    render(<TeamPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset password for Dana Smith" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't reset the password", PLAIN));
  });
});
