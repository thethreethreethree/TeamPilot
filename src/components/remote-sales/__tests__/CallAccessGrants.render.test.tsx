// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "CEO", isCompanyAdminRole: () => true }));
import { CallAccessGrants } from "../CallAccessGrants";

/** Who else can open a call (0336). Pinned 2026-12-24: a refresh after Take back that fails keeps the list and says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const GRANT = { id: "g1", granteeName: "Sam Rep", grantedByName: "Max", reason: "Shadowing", createdAt: "2026-12-20T10:00:00Z", active: true };

describe("CallAccessGrants", () => {
  it("a first read that fails says so with Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("/grants") ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ members: [] })))));
    render(<CallAccessGrants sessionId="s1" />);
    expect(await screen.findByText(/Couldn.t load who has access/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("a refresh that fails after Take back keeps the list on screen and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [] }));
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ grants: [GRANT] })) : new Response("{}", { status: 500 });
    }));
    render(<CallAccessGrants sessionId="s1" />);
    expect(await screen.findByText("Sam Rep")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/can no longer open this call/)).toBeTruthy());
    expect(screen.queryByText(/Couldn.t load who has access/)).toBeNull();
  });

  it("giving access with no answer says it may have been saved, reads the list again, and keeps the choice", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [{ id: "u2", full_name: "Sam Rep" }] }));
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      return new Response(JSON.stringify({ grants: reads === 1 ? [] : [GRANT] }));
    }));
    render(<CallAccessGrants sessionId="s1" />);
    await screen.findByRole("option", { name: "Sam Rep" });
    fireEvent.change(screen.getByLabelText("Teammate"), { target: { value: "u2" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Shadowing" } });
    fireEvent.click(screen.getByRole("button", { name: "Give access" }));
    expect(await screen.findByText("The server did not answer, so this access change may have been saved. The list below was read again: check it before trying again, so it is not done twice.")).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.getByText(/Shadowing · by Max/)).toBeTruthy();
    expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("Shadowing");
  });

  it("taking access back with no answer and a re-read that fails says the list could not be read, and keeps the list", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [] }));
      if (init?.method === "DELETE") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ grants: [GRANT] }));
    }));
    render(<CallAccessGrants sessionId="s1" />);
    expect(await screen.findByText("Sam Rep")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    expect(await screen.findByText("The server did not answer, so this access change may have been saved, and the list could not be read again. Reload the page in a moment and check it before trying again, so it is not done twice.")).toBeTruthy();
    expect(screen.queryByText(/was read again/)).toBeNull();
    expect(screen.getByText("Sam Rep")).toBeTruthy();
  });

  it("a gateway page with no sentence is taken as no answer, not as a refusal", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [] }));
      if (init?.method === "DELETE") return new Response("<html>Bad gateway</html>", { status: 502 });
      reads += 1;
      return new Response(JSON.stringify({ grants: [GRANT] }));
    }));
    render(<CallAccessGrants sessionId="s1" />);
    expect(await screen.findByText("Sam Rep")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    expect(await screen.findByText(/may have been saved\. The list below was read again/)).toBeTruthy();
    expect(screen.queryByText("That didn't work.")).toBeNull();
    expect(reads).toBe(2);
  });
});
