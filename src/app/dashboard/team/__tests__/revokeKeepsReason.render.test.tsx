// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/** Cross-exam round 30 (D3): the revoke dialog closed before the request, so a refusal lost the reason typed. It now
 *  revokes from inside the dialog: a refusal keeps it open with the reason; no answer closes it and the reason comes
 *  back the next time, said to be from a try that may have gone through. */
vi.mock("@/lib/data/team", () => ({
  fetchTeam: vi.fn(async () => ({
    members: [],
    invitations: [{ id: "inv1", email: "sam@acme.test", role: "member", code: "c", invitedAt: "2026-12-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", acceptedAt: null, revokedAt: null }],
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
import { fetchTeam } from "@/lib/data/team";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.error.mockReset(); });

async function revokeWith(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "DELETE" ? answer() : new Response("{}", { status: 200 }))));
  render(<TeamPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Revoke invitation for sam@acme.test" }));
  fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: "Hired someone else for the role" } });
  fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
}
const reason = () => screen.queryByLabelText("Reason") as HTMLInputElement | null;

describe("Team page: revoking an invitation keeps the reason typed", () => {
  it("a refusal keeps the dialog open with the reason", async () => {
    await revokeWith(async () => new Response(JSON.stringify({ error: "Admins only." }), { status: 403 }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't revoke the invitation", "Admins only."));
    expect(reason()?.value).toBe("Hired someone else for the role");
  });

  // Sweep 2026-12-25: a refusal with no sentence said "Something went wrong — try again.", which says nothing true.
  it("a refusal without a reason says the server turned it down, and keeps the reason", async () => {
    await revokeWith(async () => new Response("", { status: 400 }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't revoke the invitation", "The server turned this down without saying why. Try again in a moment."));
    expect(reason()?.value).toBe("Hired someone else for the role");
  });

  it("no answer closes it, and the reason comes back next time with a note", async () => {
    await revokeWith(async () => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(reason()).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Revoke invitation for sam@acme.test" }));
    expect((await screen.findByLabelText("Reason") as HTMLInputElement).value).toBe("Hired someone else for the role");
    // The list read again still lists it, so it was not revoked: the same reason offers Revoke again anyway (sweep 2026-12-25).
    expect(screen.getByText(/probably did not go through: Revoke again anyway sends it\./)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Revoke again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "DELETE")).toHaveLength(2));
  });

  it("no answer and a failed read: Revoke waits; Try again reads the list and then offers Revoke again anyway", async () => {
    await revokeWith(async () => {
      vi.mocked(fetchTeam).mockResolvedValueOnce({ members: [], invitations: [], mode: "live-error", unreachable: true });
      throw new TypeError("Failed to fetch");
    });
    await waitFor(() => expect(reason()).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Revoke invitation for sam@acme.test" }));
    expect((await screen.findByRole("button", { name: "Revoke" }) as HTMLButtonElement).disabled).toBe(true);
    const line = screen.getByText(/Revoke waits until Try again reads whether it did/).closest("[role]") as HTMLElement;
    vi.mocked(fetchTeam).mockResolvedValueOnce({ members: [], invitations: [], mode: "live-error", unreachable: true });
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Revoke again anyway" })).toBeTruthy();
  });

  // Supervisor round 31, improve 9: no answer read nothing back, so the invitation stayed listed as pending.
  it("no answer reads the list again and says the invitation may have been revoked", async () => {
    vi.mocked(fetchTeam).mockClear();
    await revokeWith(async () => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not sure it went through", expect.stringMatching(/may have been revoked\. The list was read again/)));
    await waitFor(() => expect(vi.mocked(fetchTeam).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(toast.error).not.toHaveBeenCalledWith(expect.anything(), "Something went wrong — try again.");
  });

  // Supervisor round 34: the read after no answer failed too, yet the toast said it was read again, the list went
  // blank and the line blamed the database.
  it("no answer and a failed read: says so, keeps the list on screen and never blames the database", async () => {
    vi.mocked(fetchTeam).mockClear();
    await revokeWith(async () => {
      vi.mocked(fetchTeam).mockResolvedValueOnce({ members: [], invitations: [], mode: "live-error", unreachable: true });
      throw new TypeError("Failed to fetch");
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not sure it went through", expect.stringMatching(/and the list could not be read again\. Press Try again in a moment/)));
    expect(toast.error).not.toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/The list was read again/));
    expect(await screen.findByText(/Couldn't reach the server to read the team again, so the list below is from before\./)).toBeTruthy();
    expect(screen.queryByText(/database rejected/)).toBeNull();
    expect(screen.getByRole("button", { name: "Revoke invitation for sam@acme.test" })).toBeTruthy();
  });

  // Cross-exam round 35, D11 and M9: the read after no answer was refused by the database. The people already shown
  // stay (the earlier test had none to lose), and the sentence says the list is from before.
  it("a refused read after no answer keeps the people shown and says the list is from before", async () => {
    const ada = { id: "u1", fullName: "Ada Member", role: "member" as const, status: "active" as const, removedAt: null, createdAt: "2026-07-01T00:00:00Z" };
    vi.mocked(fetchTeam).mockResolvedValueOnce({ members: [ada], invitations: [{ id: "inv1", email: "sam@acme.test", role: "member", code: "c", invitedAt: "2026-12-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", acceptedAt: null, revokedAt: null }], mode: "live-data" } as never);
    await revokeWith(async () => {
      vi.mocked(fetchTeam).mockResolvedValueOnce({ members: [], invitations: [], mode: "live-error", unreachable: false });
      throw new TypeError("Failed to fetch");
    });
    expect(await screen.findByText(/Couldn't read the team again: the database rejected the request, so the list below is from before\./)).toBeTruthy();
    expect(screen.getAllByText("Ada Member").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Revoke invitation for sam@acme.test" })).toBeTruthy();
  });
});
