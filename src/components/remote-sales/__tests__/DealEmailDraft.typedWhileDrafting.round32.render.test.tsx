// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { RenewalDraft } from "../RenewalDraft";

/**
 * Supervisor round 32, broken 4: the box stays editable while Draft again runs, but the check for "your changes" used
 * the text from the moment the button was pressed. A line typed while the coach wrote was lost with no way back.
 */
const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ok = (j: unknown) => ({ ok: true, status: 200, json: async () => j });

async function firstDraft() {
  fetchMock.mockResolvedValueOnce(ok({ draft: "First draft" }));
  render(<RenewalDraft dealId="d1" closeDate={null} contacts={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
  const box = (await screen.findByLabelText("Renewal email draft")) as HTMLTextAreaElement;
  await waitFor(() => expect(box.value).toBe("First draft"));
  return box;
}

describe("text typed while Draft again runs", () => {
  it("is offered back when the new draft lands", async () => {
    const box = await firstDraft();
    let land: (v: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => { land = r; }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    fireEvent.change(box, { target: { value: "First draft\nPS: see you Tuesday" } });
    await act(async () => { land(ok({ draft: "Second draft" })); });
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("First draft\nPS: see you Tuesday");
  });

  it("changes undone while drafting leave nothing to put back", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "Mine" } });
    let land: (v: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => { land = r; }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    fireEvent.change(box, { target: { value: "First draft" } });
    await act(async () => { land(ok({ draft: "Second draft" })); });
    await waitFor(() => expect(box.value).toBe("Second draft"));
    expect(screen.queryByRole("button", { name: "Put back your changes" })).toBeNull();
  });

  it("a third draft over an unedited second keeps the offer of the rep's changes (cross-exam round 32, D4)", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fetchMock.mockResolvedValueOnce(ok({ draft: "Third draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Third draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My words");
  });

  // Supervisor round 33, broken 8: Put back wiped a line added to the new draft, with no way back.
  it("Put back offers the edited new draft back in turn", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "Mine" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.change(box, { target: { value: "Second draft\nHi Dana, I added the pricing table." } });
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("Mine");
    expect(screen.getByText("Your changes replaced the new draft.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put back the new draft" }));
    expect(box.value).toBe("Second draft\nHi Dana, I added the pricing table.");
  });
});
