// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The integrity page says "could not run" once, and Re-run never leaves the last results up as if fresh or toasts
 * "complete" over a failure (finance review 2026-12-24).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import IntegrityPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const passing = { checks: [{ check_name: "Every entry balances", passed: true, detail: "" }] };
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe("Ledger integrity", () => {
  it("the route's own failure is said once", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "The integrity check could not run (see server logs). This is NOT a pass." }) })));
    render(<IntegrityPage />);
    const alert = await screen.findByRole("alert");
    expect((alert.textContent ?? "").toLowerCase().split("could not run").length - 1).toBe(1);
    expect(alert.textContent).toContain("The server logged the reason.");
  });

  it("a Re-run that loses the connection clears the last results and does not say complete", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      if (calls === 1) return ok(passing);
      throw new TypeError("Failed to fetch");
    }));
    render(<IntegrityPage />);
    await screen.findByText("Every entry balances");
    fireEvent.click(screen.getByRole("button", { name: /Re-run/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The integrity check could not run.");
    expect(alert.textContent).toContain("Check your connection and re-run it.");
    await waitFor(() => expect(screen.queryByText("Every entry balances")).toBeNull());
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("a Re-run that works says complete", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(passing)));
    render(<IntegrityPage />);
    await screen.findByText("Every entry balances");
    fireEvent.click(screen.getByRole("button", { name: /Re-run/ }));
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Integrity check complete"));
  });

  it("a 200 with no checks list is a failure, not a pass", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({})));
    render(<IntegrityPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("The integrity check could not run.");
    fireEvent.click(screen.getByRole("button", { name: /Re-run/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: /Re-run/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("an empty checks list says nothing was verified and is never toasted complete", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ checks: [] })));
    render(<IntegrityPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("returned no checks, so nothing was verified");
    fireEvent.click(screen.getByRole("button", { name: /Re-run/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: /Re-run/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("a checks field that is not a list is a failure, never toasted complete (cross-examination 2026-12-24)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ checks: {} })));
    render(<IntegrityPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The integrity check could not run.");
    expect(alert.textContent).toContain("could not be read");
    fireEvent.click(screen.getByRole("button", { name: /Re-run/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: /Re-run/ }) as HTMLButtonElement).disabled).toBe(false));
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("a gateway error page is the server, not the connection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 504, json: async () => { throw new SyntaxError("Unexpected token <"); } })));
    render(<IntegrityPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The server had a problem");
    expect(alert.textContent).not.toContain("connection");
  });

  it("a refusal with no sentence of its own says it was refused, not that the server had a problem (cross-exam 2026-12-24)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => { throw new SyntaxError("Unexpected end"); } })));
    render(<IntegrityPage />);
    const signedOut = await screen.findByRole("alert");
    expect(signedOut.textContent).toContain("Your sign-in has ended");
    expect(signedOut.textContent).not.toContain("server had a problem");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })));
    render(<IntegrityPage />);
    const refused = await screen.findByRole("alert");
    expect(refused.textContent).toContain("refused to run it for this account");
    expect(refused.textContent).not.toContain("server had a problem");
  });

  it("a 401 with the route's own sentence still says to sign in again; the MFA step keeps its sentence (supervisor round 6)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) })));
    render(<IntegrityPage />);
    const signedOut = await screen.findByRole("alert");
    expect(signedOut.textContent).toContain("Your sign-in has ended");
    expect(signedOut.textContent).not.toContain("Not authenticated");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: "Enter the code from your authenticator app to continue.", mfa: true }) })));
    render(<IntegrityPage />);
    const mfa = await screen.findByRole("alert");
    expect(mfa.textContent).toContain("Enter the code from your authenticator app");
    expect(mfa.textContent).not.toContain("sign-in has ended");
  });
});
