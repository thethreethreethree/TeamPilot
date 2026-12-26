// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ContactBrief } from "../DealBrief";
import { DealEmailDraft } from "../DealEmailDraft";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

// cx59: round 58 marks a paid AI answer that is saved nowhere, so the automatic update reload and the signed-out
// redirect wait for it. Two more remote-sales screens show exactly such an answer and carry no mark.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("paid answers that are saved nowhere hold the update (cx59)", () => {
  it("a contact brief (never stored, 'gone when you leave this page') counts while shown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            brief: { standing: "Decides the budget.", happened: [{ text: "Cares about price.", cites: [] }], risks: [], next: [] },
            writtenAt: "2026-12-26T10:00:00Z",
            calls: 2,
            recordIncluded: true,
          }),
        ),
      ),
    );
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Decides the budget.")).toBeTruthy();
    expect(screen.getByText(/not saved/)).toBeTruthy();
    expect(hasUnsentTyping()).toBe(true);
  });

  it("an AI email draft the rep has not touched (nothing sent or saved) counts while shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ draft: "Hi Dana, following up on our call." }))));
    render(
      <DealEmailDraft
        dealId="d1"
        contacts={[{ id: "c1", name: "Dana" }]}
        endpoint="rescue-draft"
        words={{ section: "Win it back", heading: "Win it back", button: "Draft a win-back email", textarea: "Win-back email", footer: "Nothing is sent." }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Draft a win-back email/ }));
    expect(((await screen.findByLabelText("Win-back email")) as HTMLTextAreaElement).value).toContain("following up");
    expect(hasUnsentTyping()).toBe(true);
  });
});
