// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ContactBrief } from "../DealBrief";
import { DealEmailDraft } from "../DealEmailDraft";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/**
 * Cross-exam round 59: a contact brief and a deal email draft are paid AI answers saved nowhere, so while one is on the
 * screen the page counts as holding something unsent: the automatic update reload and the signed-out redirect wait.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });
const BRIEF = { brief: { standing: "Signs off on budget.", happened: [{ text: "Owns the budget.", cites: [] }], risks: [], next: [] }, writtenAt: "2026-12-26T10:00:00Z", calls: 1, recordIncluded: true };

describe("ContactBrief marks its brief while shown", () => {
  it("nothing before the brief; marked once it shows; still marked when a second write is refused; gone with the page", async () => {
    const f = vi.fn(async () => json(BRIEF));
    vi.stubGlobal("fetch", f);
    const { unmount } = render(<ContactBrief contactId="c1" name="Dana" />);
    expect(hasUnsentTyping()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await screen.findByText("Owns the budget.");
    expect(hasUnsentTyping()).toBe(true);
    // A refused second write leaves the first brief on screen, so it is still the only copy.
    f.mockImplementationOnce(async () => json({ error: "Not now." }, 403));
    fireEvent.click(screen.getByRole("button", { name: /Write it again/ }));
    await screen.findByText("Not now.");
    expect(screen.getByText("Owns the budget.")).toBeTruthy();
    expect(hasUnsentTyping()).toBe(true);
    unmount();
    expect(hasUnsentTyping()).toBe(false);
  });

  it("a refused first write shows no brief and marks nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "The coach is off for this account." }, 403)));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await screen.findByText("The coach is off for this account.");
    expect(hasUnsentTyping()).toBe(false);
  });
});

const WORDS = { section: "Win it back", heading: "Win it back", button: "Draft a win-back email", textarea: "Win-back email draft", footer: "Nothing is sent." };
function renderDraft() {
  return render(<DealEmailDraft dealId="d1" contacts={[]} endpoint="rescue-draft" words={WORDS} />);
}

describe("DealEmailDraft marks the draft the coach wrote into its box", () => {
  it("nothing before the draft; marked while the box holds it; cleared box lets the page go", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ draft: "Hi Dana, following up." })));
    renderDraft();
    expect(hasUnsentTyping()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Draft a win-back email/ }));
    const box = (await screen.findByLabelText("Win-back email draft")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("Hi Dana, following up."));
    // The coach filled the box, so no input event ever named it: only the mark holds the page.
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.change(box, { target: { value: "   " } });
    expect(hasUnsentTyping()).toBe(false);
  });

  it("an empty draft shows an empty box and marks nothing; a refusal marks nothing", async () => {
    const f = vi.fn(async () => json({ draft: "" }));
    vi.stubGlobal("fetch", f);
    renderDraft();
    fireEvent.click(screen.getByRole("button", { name: /Draft a win-back email/ }));
    await screen.findByLabelText("Win-back email draft");
    expect(hasUnsentTyping()).toBe(false);
    cleanup();
    f.mockImplementation(async () => json({ error: "Couldn't draft it." }, 403));
    renderDraft();
    fireEvent.click(screen.getByRole("button", { name: /Draft a win-back email/ }));
    await screen.findByText("Couldn't draft it.");
    expect(hasUnsentTyping()).toBe(false);
  });
});
