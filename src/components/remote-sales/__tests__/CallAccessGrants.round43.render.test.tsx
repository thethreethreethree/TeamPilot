// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 43: a 409 "They already have access" left the list from before, so the person was not shown; it now reads
 * the list again. Failure lines are alerts; only "Access given" is a status.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "CEO", isCompanyAdminRole: () => true }));
import { CallAccessGrants } from "../CallAccessGrants";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const GRANT = { id: "g1", granteeName: "Sam Rep", grantedByName: "Ann Admin", reason: "Shadowing", createdAt: "2026-12-25T10:00:00Z", active: true };
function serve(post: () => Promise<Response>) {
  const st = { reads: 0, grants: [] as unknown[] };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [{ id: "u2", full_name: "Sam Rep" }] }));
    if (init?.method === "POST") return post();
    st.reads += 1;
    return new Response(JSON.stringify({ grants: st.grants }));
  }));
  return st;
}
async function give() {
  await screen.findByRole("option", { name: "Sam Rep" });
  fireEvent.change(screen.getByLabelText("Teammate"), { target: { value: "u2" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Shadowing" } });
  fireEvent.click(screen.getByRole("button", { name: "Give access" }));
}

describe("CallAccessGrants (review round 43)", () => {
  it("a 409 already-have-access reads the list again, and its line is an alert", async () => {
    const st = serve(async () => {
      st.grants = [GRANT];
      return new Response(JSON.stringify({ error: "They already have access to this call." }), { status: 409 });
    });
    render(<CallAccessGrants sessionId="s1" />);
    await give();
    const line = await screen.findByText("They already have access to this call.");
    expect(line.getAttribute("role")).toBe("alert");
    await waitFor(() => expect(st.reads).toBe(2));
    expect(await screen.findByText(/· Shadowing · by Ann Admin/)).toBeTruthy();
  });

  it("a refusal that is not a 409 does not read again; a grant given is a status", async () => {
    const st = serve(async () => new Response(JSON.stringify({ error: "That person isn't on your team." }), { status: 404 }));
    render(<CallAccessGrants sessionId="s1" />);
    await give();
    expect((await screen.findByText("That person isn't on your team.")).getAttribute("role")).toBe("alert");
    expect(st.reads).toBe(1);
    cleanup();
    serve(async () => new Response(JSON.stringify({ ok: true, grantId: "g1" }), { status: 201 }));
    render(<CallAccessGrants sessionId="s1" />);
    await give();
    expect((await screen.findByText("Access given. They and the rep have been told.")).getAttribute("role")).toBe("status");
  });
});
