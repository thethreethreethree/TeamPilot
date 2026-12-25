// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { InviteMemberDialog } from "../InviteMemberDialog";

/**
 * An invite whose answer never arrived (2026-12-24) said "Couldn't reach the server", and sending again was refused as
 * "already exists" with the link never shown. Now it says the invitation may have been made and where its link is,
 * and the list behind the dialog is read again.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function send(answer: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
  const onInvited = vi.fn();
  render(<InviteMemberDialog open canInviteAdmin onClose={() => {}} onInvited={onInvited} />);
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "dana@co.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
  return onInvited;
}

describe("Invite: an answer that never arrived", () => {
  it("no answer: may have been made, the list is read again, the email stays", async () => {
    const onInvited = send(() => {
      throw new TypeError("Failed to fetch");
    });
    expect(await screen.findByText(/may have been made\. Check Pending invitations/)).toBeTruthy();
    expect(onInvited).toHaveBeenCalled();
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe("dana@co.com");
  });

  it("a gateway page with no sentence reads the same", async () => {
    const onInvited = send(() => new Response("<html>502</html>", { status: 502 }));
    expect(await screen.findByText(/may have been made/)).toBeTruthy();
    expect(onInvited).toHaveBeenCalled();
  });

  it("a timeout with no sentence reads the same (the shared rule; the copy here left out 408)", async () => {
    const onInvited = send(() => new Response("", { status: 408 }));
    expect(await screen.findByText(/may have been made/)).toBeTruthy();
    expect(onInvited).toHaveBeenCalled();
  });

  it("a success with no link in its body reads the same", async () => {
    send(() => new Response('{"co', { status: 200 }));
    expect(await screen.findByText(/may have been made/)).toBeTruthy();
  });

  it("a refusal shows its sentence and does not claim it may have been made", async () => {
    const onInvited = send(
      () => new Response(JSON.stringify({ error: "A pending invitation already exists for this email." }), { status: 409 }),
    );
    expect(await screen.findByText("A pending invitation already exists for this email.")).toBeTruthy();
    expect(onInvited).not.toHaveBeenCalled();
  });

  it("a success shows the link", async () => {
    send(() => new Response(JSON.stringify({ code: "abc123" }), { status: 200 }));
    await waitFor(() => expect((screen.getByLabelText("Invite URL") as HTMLInputElement).value).toMatch(/\/invite\/abc123$/));
  });
});
