// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 36, D5: a held comment or reply stored "could not be read again" once and kept saying it after a Try
 * again read worked. The "read again" part now follows the latest read.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve() {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.startsWith(READ)) {
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ moments: [{ id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null }], viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
    }
    if (init?.method === "POST") throw new TypeError("Failed to fetch");
    if (url === "/api/team") return new Response(JSON.stringify({ members: [] }));
    return new Response("{}", { status: 500 });
  }));
}

describe("held lines follow the latest read (round 36)", () => {
  it("a held comment: after Try again reads the comments, the line no longer says they could not be read", async () => {
    serve();
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.change(await screen.findByPlaceholderText("What should the rep hear here?"), { target: { value: "Ask about budget" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/the comments could not be read again\. Reload the page in a moment/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, so the comment may have been saved. The comments were read again: check them before saving it again. Change the words to save it again.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("a held reply: after Try again reads the thread, the line no longer says it could not be read", async () => {
    serve();
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/the thread could not be read again/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, so the reply may have been saved. The thread was read again: check it, then change the words to send it again.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
