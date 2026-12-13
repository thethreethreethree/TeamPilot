// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RenewalDraft } from "../RenewalDraft";

/** The renewal email on a renewal deal (0479; C-ACCT-08): drafted on request, editable, copied — never sent from here. */
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (j: unknown, status = 200) => ({ ok: status < 400, status, json: async () => j });

describe("RenewalDraft", () => {
  it("drafts to the picked contact and shows an editable draft that says nothing is sent", async () => {
    fetchMock.mockResolvedValue(ok({ draft: "Hi Dana,\nYour renewal is coming up." }));
    render(<RenewalDraft dealId="d1" closeDate="2027-01-10" contacts={[{ id: "c1", name: "Dana Smith" }]} />);
    expect(screen.getByText("Renewal — 2027-01-10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
    const box = (await screen.findByLabelText("Renewal email draft")) as HTMLTextAreaElement;
    expect(box.value).toBe("Hi Dana,\nYour renewal is coming up.");
    expect(fetchMock).toHaveBeenCalledWith("/api/coach/remote/prospects/d1/renewal-draft", expect.objectContaining({ method: "POST", body: JSON.stringify({ contactId: "c1" }) }));
    expect(screen.getByText(/nothing is sent from here/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Draft again/ })).toBeTruthy();
  });
  it("no contacts: drafts to the customer, with no picker", async () => {
    fetchMock.mockResolvedValue(ok({ draft: "Hello," }));
    render(<RenewalDraft dealId="d1" closeDate={null} contacts={[]} />);
    expect(screen.queryByLabelText("Write to")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
    await screen.findByLabelText("Renewal email draft");
    expect(fetchMock.mock.calls[0]![1].body).toBe("{}");
  });
  it("suppressed and errors are said, never an empty draft box", async () => {
    fetchMock.mockResolvedValueOnce(ok({ draft: null, suppressed: true }));
    render(<RenewalDraft dealId="d1" closeDate={null} contacts={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
    expect(await screen.findByText(/isn't writing drafts on this account right now/)).toBeTruthy();
    expect(screen.queryByLabelText("Renewal email draft")).toBeNull();
    fetchMock.mockResolvedValueOnce(ok({ error: "No call with a transcript on this deal yet — the draft is written from the deal's calls." }, 409));
    fireEvent.click(screen.getByRole("button", { name: /Draft the renewal email/ }));
    expect(await screen.findByText(/No call with a transcript on this deal yet/)).toBeTruthy();
    expect(screen.queryByLabelText("Renewal email draft")).toBeNull();
  });
});
