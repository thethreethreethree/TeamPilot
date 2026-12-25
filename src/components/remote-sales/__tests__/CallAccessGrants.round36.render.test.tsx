// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "CEO", isCompanyAdminRole: () => true }));
import { CallAccessGrants } from "../CallAccessGrants";

/**
 * Supervisor round 36: a reason typed while Give access saved was wiped when it answered, and Take back wiped the
 * teammate and reason being chosen for the next grant.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const GRANT = { id: "g1", granteeName: "Sam Rep", grantedByName: "Max", reason: "Shadowing", createdAt: "2026-12-20T10:00:00Z", active: true };
const team = () => new Response(JSON.stringify({ members: [{ id: "u2", full_name: "Sam Rep" }, { id: "u3", full_name: "Ana Lee" }] }));

describe("CallAccessGrants (round 36)", () => {
  it("a reason changed while the grant saved stays when it answers", async () => {
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return team();
      if (init?.method === "POST") { await new Promise<void>((r) => { release = r; }); return new Response(JSON.stringify({ ok: true })); }
      return new Response(JSON.stringify({ grants: [] }));
    }));
    render(<CallAccessGrants sessionId="s1" />);
    await screen.findByRole("option", { name: "Sam Rep" });
    fireEvent.change(screen.getByLabelText("Teammate"), { target: { value: "u2" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Shadowing" } });
    fireEvent.click(screen.getByRole("button", { name: "Give access" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Training example" } });
    await act(async () => { release(); });
    expect(await screen.findByText(/Access given/)).toBeTruthy();
    expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("Training example");
    expect((screen.getByLabelText("Teammate") as HTMLSelectElement).value).toBe("");
  });

  it("Take back leaves the teammate and reason being chosen", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return team();
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ grants: [GRANT] }));
    }));
    render(<CallAccessGrants sessionId="s1" />);
    await screen.findByRole("option", { name: "Ana Lee" });
    fireEvent.change(screen.getByLabelText("Teammate"), { target: { value: "u3" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Coaching" } });
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    expect(await screen.findByText(/can no longer open this call/)).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("Coaching"));
    expect((screen.getByLabelText("Teammate") as HTMLSelectElement).value).toBe("u3");
  });
});
