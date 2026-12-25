// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { RenewalDraft } from "../RenewalDraft";
import { RescueDraft } from "../RescueDraft";

/**
 * A deal email draft is the rep's to change. Draft again wrote the new draft over their changes with no way back, and a
 * suppressed answer wiped the box. A new draft now keeps the changes one press away, and a suppressed answer leaves the
 * box as it is. Renewal, rescue and pre-meeting drafts are one component (A21).
 */
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (j: unknown) => ({ ok: true, status: 200, json: async () => j });

async function firstDraft() {
  fetchMock.mockResolvedValueOnce(ok({ draft: "First draft" }));
  render(<RenewalDraft dealId="d1" closeDate={null} contacts={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
  const box = (await screen.findByLabelText("Renewal email draft")) as HTMLTextAreaElement;
  await waitFor(() => expect(box.value).toBe("First draft"));
  return box;
}

describe("deal email drafts keep the rep's changes", () => {
  it("Draft again over changed text shows the new draft and offers the changes back", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    expect(screen.getByText(/The new draft replaced your changes/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My own words");
    expect(screen.queryByText(/The new draft replaced your changes/)).toBeNull();
  });

  it("Draft again over an unchanged draft offers nothing back", async () => {
    const box = await firstDraft();
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    expect(screen.queryByText(/The new draft replaced your changes/)).toBeNull();
  });

  it("a suppressed answer leaves the changed draft in the box", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ suppressed: true }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    expect(await screen.findByText(/isn't writing drafts on this account/)).toBeTruthy();
    expect((screen.getByLabelText("Renewal email draft") as HTMLTextAreaElement).value).toBe("My own words");
  });

  // Cross-exam round 35, D12: a draft put back after the rep added a line to it was dropped when another draft landed
  // over their own text, losing that line.
  it("a put-back draft the rep added to is kept when another draft lands", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.change(box, { target: { value: "Second draft\nP.S. my added line" } });
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My own words");
    fetchMock.mockResolvedValueOnce(ok({ draft: "Third draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Third draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back the earlier version" }));
    expect(box.value).toBe("Second draft\nP.S. my added line");
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My own words");
  });

  it("a put-back pressed while the next draft is being written is still kept", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.change(box, { target: { value: "Second draft\nP.S. my added line" } });
    let land: (v: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => { land = r; }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My own words");
    land(ok({ draft: "Third draft" }));
    await waitFor(() => expect(box.value).toBe("Third draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back the earlier version" }));
    expect(box.value).toBe("Second draft\nP.S. my added line");
  });

  it("an offered draft with nothing added is not kept as an earlier version", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    fetchMock.mockResolvedValueOnce(ok({ draft: "Third draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Third draft"));
    expect(screen.queryByRole("button", { name: "Put back the earlier version" })).toBeNull();
  });

  // Cross-exam round 37, D3: a second round of put-back-and-add wrote over the first earlier version, losing its words.
  it("two rounds of put-back-and-add keep both earlier versions, each offered back", async () => {
    const box = await firstDraft();
    fireEvent.change(box, { target: { value: "My own words" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Second draft"));
    fireEvent.change(box, { target: { value: "Second draft\nP.S. first added line" } });
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    fetchMock.mockResolvedValueOnce(ok({ draft: "Third draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Third draft"));
    fireEvent.change(box, { target: { value: "Third draft\nP.S. second added line" } });
    fireEvent.click(screen.getByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("My own words");
    fetchMock.mockResolvedValueOnce(ok({ draft: "Fourth draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    await waitFor(() => expect(box.value).toBe("Fourth draft"));
    fireEvent.click(screen.getByRole("button", { name: "Put back earlier version 1" }));
    expect(box.value).toBe("Second draft\nP.S. first added line");
    fireEvent.click(screen.getByRole("button", { name: "Put back the earlier version" }));
    expect(box.value).toBe("Third draft\nP.S. second added line");
  });

  it("the rescue draft behaves the same", async () => {
    fetchMock.mockResolvedValueOnce(ok({ draft: "First draft" }));
    render(<RescueDraft dealId="d1" contacts={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Draft a re-engagement email/ }));
    const box = (await screen.findByLabelText("Re-engagement email draft")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("First draft"));
    fireEvent.change(box, { target: { value: "Mine" } });
    fetchMock.mockResolvedValueOnce(ok({ draft: "Second draft" }));
    fireEvent.click(screen.getByRole("button", { name: /Draft again/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Put back your changes" }));
    expect(box.value).toBe("Mine");
  });
});
