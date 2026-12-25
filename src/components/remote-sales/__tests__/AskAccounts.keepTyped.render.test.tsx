// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/** Ask across accounts (sweep 2026-12-25): a follow-up typed while the answer comes is kept; the question asked clears. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { AskAccounts } from "../AskAccounts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount() {
  const st = { release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async () => {
    await new Promise<void>((r) => { st.release = r; });
    return new Response(JSON.stringify({ answer: "Acme has gone quiet.", citations: [], accounts: 3, capped: false }));
  }));
  render(<AskAccounts scope="team" />);
  return st;
}
const box = () => screen.getByLabelText("Question about these accounts") as HTMLInputElement;

describe("AskAccounts keeps a follow-up typed while it answers", () => {
  it("a follow-up typed while the answer came stays in the box", async () => {
    const st = mount();
    fireEvent.change(box(), { target: { value: "Which accounts are quiet?" } });
    fireEvent.submit(box().closest("form")!);
    fireEvent.change(box(), { target: { value: "And which have one contact?" } });
    await act(async () => { st.release(); });
    await screen.findByText("Acme has gone quiet.");
    expect(box().value).toBe("And which have one contact?");
  });

  it("the question asked clears when the box still holds it", async () => {
    const st = mount();
    fireEvent.change(box(), { target: { value: "Which accounts are quiet?" } });
    fireEvent.submit(box().closest("form")!);
    await act(async () => { st.release(); });
    await screen.findByText("Acme has gone quiet.");
    expect(box().value).toBe("");
  });
});
