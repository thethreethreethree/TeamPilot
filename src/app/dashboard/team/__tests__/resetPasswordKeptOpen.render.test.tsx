// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Cross-exam round 29: the temporary password is shown once, and one stray Escape or click outside the box threw it
 *  away before it was copied. The first stray close is now held with a note, as typed text is; "Done", a second close,
 *  or a close after copying still close at once. */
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
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";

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

const PASSWORD = async () => new Response(JSON.stringify({ password: "Tq7-orbit-lamp", mustChangeOnLogin: true }), { status: 200 });
const NOTE = /shown only once\. Press Escape or click outside again/;
const backdrop = () => screen.getByRole("dialog", { name: "Temporary password" }).parentElement as HTMLElement;

describe("Team page: the temporary password survives a stray close", () => {
  it("the first click outside is held with a note; the second closes", async () => {
    await resetWith(PASSWORD);
    await screen.findByText("Tq7-orbit-lamp");
    fireEvent.click(backdrop());
    expect(screen.getByText("Tq7-orbit-lamp")).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    fireEvent.click(backdrop());
    expect(screen.queryByText("Tq7-orbit-lamp")).toBeNull();
  });

  it("the first Escape is held the same way", async () => {
    await resetWith(PASSWORD);
    await screen.findByText("Tq7-orbit-lamp");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText("Tq7-orbit-lamp")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Tq7-orbit-lamp")).toBeNull();
  });

  it("once copied, a click outside closes at once", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => {}) } });
    await resetWith(PASSWORD);
    await screen.findByText("Tq7-orbit-lamp");
    fireEvent.click(screen.getByRole("button", { name: "Copy password" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy password" }).querySelector(".text-emerald-400")).not.toBeNull());
    fireEvent.click(backdrop());
    expect(screen.queryByText("Tq7-orbit-lamp")).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("Done closes at once", async () => {
    await resetWith(PASSWORD);
    await screen.findByText("Tq7-orbit-lamp");
    fireEvent.click(screen.getByRole("button", { name: /Done/ }));
    expect(screen.queryByText("Tq7-orbit-lamp")).toBeNull();
  });
});
