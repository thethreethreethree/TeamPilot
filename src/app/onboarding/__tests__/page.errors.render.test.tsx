// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: company setup is a new customer's first action. A dropped connection showed "Failed to fetch", a
 * gateway page on join showed a JSON parse error, and a database error on launch showed the database's own words.
 */
const st = vi.hoisted(() => ({
  push: vi.fn(),
  rpc: { data: null, error: null } as { data: unknown; error: unknown },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: st.push, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => st.rpc,
  }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
import OnboardingPage from "../page";

const fetchMock = vi.fn();
beforeEach(() => {
  st.push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function join() {
  render(<OnboardingPage />);
  fireEvent.click(screen.getByText(/Join with an invite code/));
  fireEvent.change(screen.getByPlaceholderText("Invite code"), { target: { value: "ABC123" } });
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  return (await screen.findByRole("alert")).textContent;
}

async function launch() {
  render(<OnboardingPage />);
  const go = () => fireEvent.click(screen.getByRole("button", { name: /Continue|Launch ELOSTATE/ }));
  fireEvent.change(screen.getByPlaceholderText("Acme Corp"), { target: { value: "Acme" } });
  go();
  fireEvent.click(screen.getByRole("button", { name: "Technology" }));
  fireEvent.click(screen.getByRole("button", { name: "1-10" }));
  fireEvent.click(screen.getByRole("button", { name: "Growth" }));
  go();
  fireEvent.click(screen.getByRole("button", { name: /Improve team execution/ }));
  go();
  fireEvent.change(screen.getByPlaceholderText("Your name"), { target: { value: "Ana" } });
  go();
  go();
  go();
  return (await screen.findByRole("alert")).textContent;
}

describe("Company setup errors read as sentences", () => {
  it("a dropped connection on join says the server could not be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await join()).toBe("Couldn't reach the server. Check your connection and try again.");
  });
  it("a gateway page on join reads as the plain fallback, not a parse error", async () => {
    fetchMock.mockResolvedValue(new Response("<!DOCTYPE html><html>502</html>", { status: 502 }));
    expect(await join()).toBe("Couldn't join with that code.");
  });
  it("the server's own sentence on join is kept", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "That code was sent to a different email." }, { status: 403 }));
    expect(await join()).toBe("That code was sent to a different email.");
  });
  it("a database error on launch reads as the plain fallback", async () => {
    st.rpc = { data: null, error: Object.assign(new Error('duplicate key value violates unique constraint "companies_pkey"'), { code: "23505" }) };
    expect(await launch()).toBe("Could not complete setup. Please try again.");
    expect(st.push).not.toHaveBeenCalled();
  });
  it("the setup function's own sentence on launch is kept", async () => {
    st.rpc = { data: null, error: Object.assign(new Error("Company name is required"), { code: "P0001" }) };
    expect(await launch()).toBe("Company name is required");
  });
});

describe("onboarding after signing up from an invite link (audit 2026-12-15)", () => {
  it("opens on joining that team with the code filled in, and joining clears it", async () => {
    window.localStorage.setItem("elostate.pendingInvite.v1", JSON.stringify({ code: "TEAM42", at: Date.now() }));
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    render(<OnboardingPage />);
    const box = (await screen.findByPlaceholderText("Invite code")) as HTMLInputElement;
    expect(box.value).toBe("TEAM42");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).code).toBe("TEAM42");
    expect(window.localStorage.getItem("elostate.pendingInvite.v1")).toBeNull();
  });

  it("with nothing pending it opens on creating a company, as before", () => {
    window.localStorage.clear();
    render(<OnboardingPage />);
    expect(screen.queryByPlaceholderText("Invite code")).toBeNull();
    expect(screen.getByText(/Join with an invite code/)).toBeTruthy();
  });
});

describe("onboarding after starting an access-key redemption (audit 2026-12-15)", () => {
  it("points back to the access key page instead of only offering a new company", () => {
    window.localStorage.clear();
    window.localStorage.setItem("elostate.pendingRedeem.v1", String(Date.now()));
    render(<OnboardingPage />);
    const link = screen.getByRole("link", { name: "Finish on the access key page" });
    expect(link.getAttribute("href")).toBe("/redeem");
  });
});
