// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { AskAccounts, ACCOUNT_STARTERS } from "../AskAccounts";

/** C-AI-34: a starter asks at once; [A#] opens the account; follow-ups carry the thread; switched-off and errors are said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("AskAccounts", () => {
  it("a starter asks; a cited account opens its page; a follow-up sends the thread back", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ answer: "Acme has gone quiet [A1].", citations: [{ ref: 1, accountId: "a1", name: "Acme" }], accounts: 3, capped: false })));
    vi.stubGlobal("fetch", f);
    render(<AskAccounts scope="team" />);
    fireEvent.click(screen.getByRole("button", { name: ACCOUNT_STARTERS[0] }));
    fireEvent.click(await screen.findByRole("button", { name: "Acme" }));
    expect(push).toHaveBeenCalledWith("/dashboard/remote-sales/accounts/a1");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ question: ACCOUNT_STARTERS[0], scope: "team", history: [] });
    expect(screen.getByText(/Based on 3 accounts/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "What should I say to them?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findAllByRole("button", { name: "Acme" });
    expect(JSON.parse(String(f.mock.calls[1]![1]!.body)).history).toEqual([{ question: ACCOUNT_STARTERS[0], answer: "Acme has gone quiet [A1]." }]);
  });
  it("a switched-off coach and a failed request are said", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: null, suppressed: true }))));
    render(<AskAccounts scope="mine" />);
    fireEvent.click(screen.getByRole("button", { name: ACCOUNT_STARTERS[1] }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/switched off/);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Couldn't read the accounts — try again." }), { status: 500 })));
    render(<AskAccounts scope="mine" />);
    fireEvent.click(screen.getByRole("button", { name: ACCOUNT_STARTERS[1] }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't read the accounts/);
  });
  it("C-AI-54: the prompt library fills the box with an account prompt; nothing is sent until Ask", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({})));
    vi.stubGlobal("fetch", f);
    render(<AskAccounts scope="mine" />);
    fireEvent.click(screen.getByRole("button", { name: /Prompt library/ }));
    fireEvent.click(screen.getByRole("button", { name: "Customers with no open deal" }));
    expect((screen.getByLabelText("Question about these accounts") as HTMLInputElement).value).toMatch(/^Which accounts have won deals but no open deal/);
    expect(f).not.toHaveBeenCalled();
  });
  it("C-AI-35: with filters on, the ids go with the question and the box says how many", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ answer: "None.", citations: [], accounts: 2, capped: false })));
    vi.stubGlobal("fetch", f);
    render(<AskAccounts scope="team" ids={["a1", "a2"]} />);
    expect(screen.getByPlaceholderText(/Ask about the 2 filtered accounts/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: ACCOUNT_STARTERS[0] }));
    await screen.findByText(/Based on 2 accounts/);
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body)).ids).toEqual(["a1", "a2"]);
  });
});

describe("AskAccounts — the accounts in view change while an answer is on its way (review 2026-12-15)", () => {
  // Review round 61: kept in the earlier conversation (paid for, saved nowhere), never in the new one.
  it("the late answer about the old accounts is kept apart, not put in the new conversation", async () => {
    const { render, screen, fireEvent, act } = await import("@testing-library/react");
    let release: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { release = r; })));
    const { rerender } = render(<AskAccounts scope="mine" />);
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which ones are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    rerender(<AskAccounts scope="team" />);
    await act(async () => { release(new Response(JSON.stringify({ answer: "Answer about my accounts.", citations: [], accounts: 2 }))); });
    expect(screen.queryByRole("list", { name: "This conversation" })).toBeNull();
    expect(screen.getByRole("list", { name: "Earlier conversation" }).textContent).toMatch(/Answer about my accounts\./);
  });
  it("while the list behind it reloads, nothing is asked and the typed question stays (Accounts review 2026-12-21)", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ answer: "x", citations: [], accounts: 1 })));
    vi.stubGlobal("fetch", f);
    render(<AskAccounts scope="team" ids={["a1"]} waiting />);
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Who went quiet?" } });
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: ACCOUNT_STARTERS[0] }));
    expect(f).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Question about these accounts") as HTMLInputElement).value).toBe("Who went quiet?");
  });
});
