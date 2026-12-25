// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// An accept whose answer never arrived (2026-12-24): it said "Couldn't reach the server", and pressing again was
// refused as "already accepted" while the person was in the team. Now it says it may have gone through, and the
// server answers the repeat as a success.

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ code: "INV123" }),
}));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
}));

import InviteAcceptPage from "../page";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let accept: () => Response;

beforeEach(() => {
  push.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/team/accept?")) return json(200, { status: "valid", email: "a@b.co" });
      if (url === "/api/team/accept" && init?.method === "POST") return accept();
      if (url === "/api/me/landing") return json(200, { landing: "/dashboard/remote-sales" });
      throw new Error("unexpected " + url);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pressAccept = async () =>
  fireEvent.click(await screen.findByRole("button", { name: /accept invitation/i }));

describe("invite: an accept whose answer never arrived", () => {
  it("says it may have been accepted, and the repeat lets them in", async () => {
    render(<InviteAcceptPage />);
    accept = () => {
      throw new TypeError("Failed to fetch");
    };
    await pressAccept();
    expect(await screen.findByText(/may have been accepted/i)).toBeTruthy();
    accept = () => json(200, { companyId: "co-1", alreadyAccepted: true });
    await pressAccept();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/remote-sales"), { timeout: 12_000 }); // a 1.5s timer; slack for a loaded machine (supervisor round 27)
  });

  it("a gateway page with no sentence reads the same", async () => {
    render(<InviteAcceptPage />);
    accept = () => new Response("<html>502</html>", { status: 502 });
    await pressAccept();
    expect(await screen.findByText(/may have been accepted/i)).toBeTruthy();
  });

  it("a server error with no sentence reads the same", async () => {
    render(<InviteAcceptPage />);
    accept = () => json(503, {});
    await pressAccept();
    expect(await screen.findByText(/may have been accepted/i)).toBeTruthy();
  });

  it("a timeout with no sentence reads the same (the shared rule; the copy here left out 408)", async () => {
    render(<InviteAcceptPage />);
    accept = () => new Response("", { status: 408 });
    await pressAccept();
    expect(await screen.findByText(/may have been accepted/i)).toBeTruthy();
  });

  it("a success whose body was cut off still lets them in", async () => {
    render(<InviteAcceptPage />);
    accept = () => new Response('{"companyId":"co', { status: 200 });
    await pressAccept();
    expect(await screen.findByText(/welcome|joined|all set/i)).toBeTruthy();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/remote-sales"), { timeout: 12_000 }); // a 1.5s timer; slack for a loaded machine (supervisor round 27)
  });

  it("a refusal with no sentence says it failed, not that it may have worked", async () => {
    render(<InviteAcceptPage />);
    accept = () => json(400, {});
    await pressAccept();
    expect(await screen.findByText(/couldn.t accept|accept failed/i)).toBeTruthy();
  });

  it("a refusal shows the server's sentence", async () => {
    render(<InviteAcceptPage />);
    accept = () => json(422, { error: "Invitation expired" });
    await pressAccept();
    expect(await screen.findByText("Invitation expired")).toBeTruthy();
  });
});
