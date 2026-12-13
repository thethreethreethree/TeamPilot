// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { PreMeetingDraft } from "../PreMeetingDraft";
import { RescueDraft } from "../RescueDraft";

/** C-AI-47: the pre-meeting email is asked of its own route for the chosen contact and shown editable; the shared shape keeps Win it back on its route. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PreMeetingDraft", () => {
  it("drafts for the chosen contact from pre-meeting-draft and shows it to edit; nothing is sent", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ draft: "Hi Dana, see you Tuesday." })));
    vi.stubGlobal("fetch", f);
    render(<PreMeetingDraft dealId="d1" contacts={[{ id: "c1", name: "Dana" }]} />);
    expect(screen.getByText("Before the call")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Draft a pre-meeting email/ }));
    expect(((await screen.findByLabelText("Pre-meeting email draft")) as HTMLTextAreaElement).value).toBe("Hi Dana, see you Tuesday.");
    expect(f.mock.calls[0]![0]).toBe("/api/coach/remote/prospects/d1/pre-meeting-draft");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ contactId: "c1" });
    expect(screen.getByText(/nothing is sent from here/)).toBeTruthy();
  });
  it("a refusal is said; Win it back still asks rescue-draft", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ error: "This deal has no upcoming call booked." }), { status: 409 }));
    vi.stubGlobal("fetch", f);
    render(<PreMeetingDraft dealId="d1" contacts={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Draft a pre-meeting email/ }));
    expect((await screen.findByRole("status")).textContent).toMatch(/no upcoming call/);
    cleanup();
    render(<RescueDraft dealId="d2" contacts={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Draft a re-engagement email/ }));
    await screen.findByRole("status");
    expect(f.mock.calls.at(-1)![0]).toBe("/api/coach/remote/prospects/d2/rescue-draft");
  });
});
