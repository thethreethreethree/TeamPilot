// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { AskAccounts } from "../AskAccounts";

/**
 * Supervisor round 60: a search or filter that changed the accounts in view threw the paid answers away. They are now
 * kept, read only, under "Asked about the accounts shown before the list changed", and a second change adds to them.
 */
afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

const answerFor = (q: string) => new Response(JSON.stringify({ answer: `Answer to ${q}`, citations: [], accounts: 2, capped: false }));

async function ask(text: string) {
  fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByText(`Answer to ${text}`);
}

describe("AskAccounts — answers kept when the accounts in view change (supervisor round 60)", () => {
  it("keeps the old answer below, adds a second change to it, and Put it away clears it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i?: RequestInit) => answerFor(JSON.parse(String(i!.body)).question)));
    const { rerender, container } = render(<AskAccounts scope="team" ids={["1", "2"]} />);
    await ask("Which are quiet?");
    rerender(<AskAccounts scope="team" ids={["1"]} />);
    const earlier = await screen.findByRole("list", { name: "Earlier conversation" });
    expect(within(earlier).getByText("Answer to Which are quiet?")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "This conversation" })).toBeNull();
    expect(container.querySelector('[data-unsent="result"]')).not.toBeNull();
    await ask("Who has one contact?");
    rerender(<AskAccounts scope="team" ids={["2"]} />);
    const both = await screen.findByRole("list", { name: "Earlier conversation" });
    expect(within(both).getByText("Answer to Which are quiet?")).toBeTruthy();
    expect(within(both).getByText("Answer to Who has one contact?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put it away" }));
    expect(screen.queryByRole("list", { name: "Earlier conversation" })).toBeNull();
    expect(container.querySelector('[data-unsent="result"]')).toBeNull();
  });
  it("a kept answer says the search and filters it was asked under (review round 61)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i?: RequestInit) => answerFor(JSON.parse(String(i!.body)).question)));
    const { rerender } = render(<AskAccounts scope="team" ids={["1"]} about="searched “acme”, 1 filter on" />);
    await ask("Which are quiet?");
    rerender(<AskAccounts scope="team" ids={["2"]} about="2 filters on" />);
    const earlier = await screen.findByRole("list", { name: "Earlier conversation" });
    expect(earlier.textContent).toMatch(/Based on 2 accounts, searched “acme”, 1 filter on/);
  });
  it("nothing is kept when there was no answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answerFor("x")));
    const { rerender } = render(<AskAccounts scope="team" ids={["1", "2"]} />);
    rerender(<AskAccounts scope="team" ids={["1"]} />);
    expect(screen.queryByText(/Asked about the accounts shown before/)).toBeNull();
  });
});
