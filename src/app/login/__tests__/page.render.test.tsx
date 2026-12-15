// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review 2026-12-15: the sign-in page is the first screen a customer sees. A failed profile read after signing in was
 * read as "no company" and sent an existing customer to set one up; a dropped connection showed "Failed to fetch".
 */
const st = vi.hoisted(() => ({ push: vi.fn(), signIn: vi.fn(), profile: { data: { company_id: "co1" }, error: null } as { data: unknown; error: unknown } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: st.push, refresh: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => st.profile }) }) }),
  }),
}));
vi.mock("@/lib/auth/signInViaServer", () => ({ signInViaServer: (...a: unknown[]) => st.signIn(...a) }));
vi.mock("@/lib/nav/landing", () => ({ fetchLanding: async () => "/dashboard/remote-sales" }));
vi.mock("@/components/auth/OAuthButtons", () => ({ OAuthButtons: () => null }));
vi.mock("@/components/pwa/InstallPrompt", () => ({ InstallPrompt: () => null }));
vi.mock("@/components/brand/Logo", () => ({ BrandLogo: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
import LoginPage from "../page";

beforeEach(() => {
  st.push.mockReset();
  st.signIn.mockReset();
  st.profile = { data: { company_id: "co1" }, error: null };
});
afterEach(cleanup);

async function signIn() {
  render(<LoginPage />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "rep@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
  fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
}

describe("Sign in", () => {
  it("a failed profile read sends the customer to their landing, not to set up a company", async () => {
    st.signIn.mockResolvedValue(null);
    st.profile = { data: null, error: { message: "timeout" } };
    await signIn();
    await waitFor(() => expect(st.push).toHaveBeenCalled());
    expect(st.push).not.toHaveBeenCalledWith("/onboarding");
    expect(st.push).toHaveBeenCalledWith("/dashboard/remote-sales");
  });
  it("no company yet still goes to onboarding", async () => {
    st.signIn.mockResolvedValue(null);
    st.profile = { data: { company_id: null }, error: null };
    await signIn();
    await waitFor(() => expect(st.push).toHaveBeenCalledWith("/onboarding"));
  });
  it("a dropped connection reads as a plain sentence", async () => {
    st.signIn.mockRejectedValue(new TypeError("Failed to fetch"));
    await signIn();
    expect(await screen.findByText("Couldn't reach the server. Check your connection and try again.")).toBeTruthy();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  });
});
