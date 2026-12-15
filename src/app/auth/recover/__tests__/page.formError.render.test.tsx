// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review 2026-12-15: the recovery link is one-time. A typo in the confirmation, a short password or a password the
 * server refused switched the page to its error screen, which hides the form, so the person had to request a new
 * email. Those mistakes now stay on the form; only a bad link reaches the error screen, which offers a new link.
 */
const st = vi.hoisted(() => ({ update: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: st.push, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: {
      verifyOtp: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      updateUser: (...a: unknown[]) => st.update(...a),
    },
  }),
}));
vi.mock("@/lib/nav/landing", () => ({ fetchLanding: async () => "/dashboard" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
import RecoverPage from "../page";

beforeEach(() => {
  st.update.mockReset();
  st.push.mockReset();
  window.history.replaceState(null, "", "/auth/recover?token_hash=abc&type=recovery");
});
afterEach(cleanup);

async function fill(pw: string, confirm: string) {
  render(<RecoverPage />);
  const p = await screen.findByLabelText("New password");
  fireEvent.change(p, { target: { value: pw } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: confirm } });
  fireEvent.submit(p.closest("form")!);
}

describe("Password recovery form", () => {
  it("a mismatch stays on the form, with the reason, and can be corrected", async () => {
    await fill("correct horse", "correct hrose");
    expect((await screen.findByRole("alert")).textContent).toBe("Passwords don't match.");
    expect(screen.getByLabelText("New password")).toBeTruthy();
    expect(screen.queryByText("Couldn't complete recovery")).toBeNull();
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "correct horse" } });
    st.update.mockResolvedValue({ error: null });
    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);
    expect(await screen.findByText("Password updated")).toBeTruthy();
  });
  it("a short password stays on the form", async () => {
    await fill("short", "short");
    expect((await screen.findByRole("alert")).textContent).toBe("Password must be at least 8 characters.");
    expect(screen.getByLabelText("New password")).toBeTruthy();
  });
  it("a password the server refuses stays on the form, so another can be tried", async () => {
    st.update.mockResolvedValue({ error: { message: "New password should be different from the old password." } });
    await fill("correct horse", "correct horse");
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByLabelText("New password")).toBeTruthy();
    expect(screen.queryByText("Couldn't complete recovery")).toBeNull();
  });
});
