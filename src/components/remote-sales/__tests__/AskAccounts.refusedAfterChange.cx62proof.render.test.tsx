// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { AskAccounts } from "../AskAccounts";

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("cx62: AskAccounts, a question refused after the accounts in view changed", () => {
  it("says the question was not answered instead of saying nothing", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async () => {
      await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify({ error: "Couldn't read these accounts just now. Try again." }), { status: 500 });
    }));
    const { rerender } = render(<AskAccounts scope="team" ids={["1", "2"]} />);
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(release).not.toBeNull());
    rerender(<AskAccounts scope="team" ids={["1"]} />);
    await act(async () => { release!(); });
    await waitFor(() => expect(screen.queryAllByRole("alert").concat(screen.queryAllByRole("status")).some((el) => /Which are quiet|Try again|not answer|couldn/i.test(el.textContent ?? ""))).toBe(true), { timeout: 1000 });
    // The server's own reason, not a claim that answers are switched off (cross-exam round 63, mutation M13).
    expect(screen.getByText("The answer to “Which are quiet?” was not given: Couldn't read these accounts just now. Try again.")).toBeTruthy();
  });
  it("an answer switched off after the accounts in view changed says so too (review round 62)", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async () => {
      await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify({ answer: null, suppressed: true }));
    }));
    const { rerender } = render(<AskAccounts scope="team" ids={["1", "2"]} />);
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(release).not.toBeNull());
    rerender(<AskAccounts scope="team" ids={["1"]} />);
    await act(async () => { release!(); });
    expect(await screen.findByText("The answer to “Which are quiet?” was not given: coaching answers are switched off for this account right now.")).toBeTruthy();
  });
});
