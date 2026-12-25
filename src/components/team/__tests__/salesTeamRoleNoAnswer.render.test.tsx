// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MAY_HAVE_GONE_THROUGH, UNSURE_TITLE } from "@/lib/http/fetchJson";

/**
 * Batch I (2026-12-24): a role change with no answer put the old role back and said "Couldn't update". The change may
 * have landed, so the old role could be untrue. It now says the change may have gone through and reads the team again.
 */
const toastError = vi.fn();
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: toastError }) }));
vi.mock("@/components/team/AddAgentDialog", () => ({ AddAgentDialog: () => null }));
vi.mock("@/components/team/TeamPasswordsDialog", () => ({ TeamPasswordsDialog: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
import { SalesTeamAccess } from "../SalesTeamAccess";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); toastError.mockReset(); });

describe("Sales team role change with no answer", () => {
  it("shows the role the server has and says the change may have gone through", async () => {
    let tried = false;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { tried = true; throw new TypeError("Failed to fetch"); }
      const role = tried ? "admin" : "staff";
      return new Response(JSON.stringify({ isManager: true, members: [{ id: "m1", fullName: "Ana", companyRole: "staff", salesCoachRole: role }], pendingInvites: [] }), { status: 200 });
    }));
    render(<SalesTeamAccess product="Remote Sales" />);
    await screen.findByText("Ana");
    fireEvent.click(screen.getByRole("button", { name: "Admin" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH));
    await waitFor(() => expect(screen.getByRole("button", { name: "Admin" }).className).toMatch(/text-brand/));
    expect(toastError).not.toHaveBeenCalledWith("Couldn't update", expect.anything());
  });

  it("the change did not land: the old role shows, read from the server", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ isManager: true, members: [{ id: "m1", fullName: "Ana", companyRole: "staff", salesCoachRole: "staff" }], pendingInvites: [] }), { status: 200 });
    }));
    render(<SalesTeamAccess product="Remote Sales" />);
    await screen.findByText("Ana");
    fireEvent.click(screen.getByRole("button", { name: "Admin" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH));
    await waitFor(() => expect(screen.getByRole("button", { name: "Staff" }).className).toMatch(/text-brand/));
    expect(screen.getByRole("button", { name: "Admin" }).className).not.toMatch(/text-brand/);
  });
});
