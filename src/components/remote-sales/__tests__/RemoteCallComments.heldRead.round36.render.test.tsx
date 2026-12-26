// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Cross-exam round 36, D5: a held comment or reply stored "could not be read again" once and kept saying it after a Try
 * again read worked. The "read again" part now follows the latest read.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// Review round 46: each lost answer here comes back after the comment route's time (COMMENT_ROUTE_MAX_S) plus the margin, so a read
// that works and shows nothing means it was probably not saved. A read inside that time: RemoteCallComments.window.round46.
let clock = Date.parse("2026-12-26T10:00:00Z");
const late = () => {
  clock += (COMMENT_ROUTE_MAX_S + 16) * 1000; // past the route's time plus the margin (review round 47: 60 s now)
};
beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function serve() {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.startsWith(READ)) {
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ moments: [{ id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null }], viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
    }
    if (init?.method === "POST") {
      late();
      throw new TypeError("Failed to fetch");
    }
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
    // The panel's refresh notice has its own Try again: the held line's is the one pressed here.
    const line = await screen.findByText(/the comments could not be read again\. The Save buttons wait until Try again reads them/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the comments read again do not show this comment, so it probably was not saved. Press a Save button again anyway to save it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save and send to rep again anyway" })).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("a held reply: after Try again reads the thread, the line no longer says it could not be read", async () => {
    serve();
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const line = await screen.findByText(/the thread could not be read again\. Send reply waits until Try again reads it/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the thread read again does not show this reply, so it probably was not sent. Press Send reply again anyway to send it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send reply again anyway" })).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});

/**
 * (sweep 2026-12-25) The held lines said to reload the page, which threw away the held words. Their Try again reads in
 * place: a comment or reply of mine with these words that is new since the press means it was saved, so the box clears
 * and the hold is released; a read that fails again keeps the line and Try again.
 */
describe("Try again on a held line (sweep 2026-12-25)", () => {
  const base = { id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null };
  function serveFound(found: "found" | "fails", extra: Record<string, unknown>) {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.startsWith(READ)) {
        reads += 1;
        if (reads === 2 || (reads > 2 && found === "fails")) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ moments: reads === 1 ? [base] : [base, extra], viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
      }
      if (init?.method === "POST") {
      late();
      throw new TypeError("Failed to fetch");
    }
      if (url === "/api/team") return new Response(JSON.stringify({ members: [] }));
      return new Response("{}", { status: 500 });
    }));
    return () => reads;
  }

  it("a held comment found by Try again: the box clears, Save is free, and the line says it was saved", async () => {
    serveFound("found", { id: "c2", kind: "comment", atSeconds: 0, label: "You", detail: "Ask about budget", points: null, authorId: "mgr" });
    render(<RemoteCallComments sessionId="s1" />);
    const box = (await screen.findByPlaceholderText("What should the rep hear here?")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    const line = await screen.findByText(/the comments could not be read again\. The Save buttons wait until Try again/);
    expect(line.getAttribute("role")).toBe("alert");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, but the comment was saved. It is in the comments above.")).toBeTruthy();
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    expect((screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a held comment whose Try again read fails again keeps the line, the words, the hold and Try again", async () => {
    const reads = serveFound("fails", {});
    render(<RemoteCallComments sessionId="s1" />);
    const box = (await screen.findByPlaceholderText("What should the rep hear here?")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    const line = await screen.findByText(/the comments could not be read again\. The Save buttons wait until Try again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    const still = screen.getByText(/the comments could not be read again\. The Save buttons wait until Try again/);
    await waitFor(() => expect((within(still).getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect(box.value).toBe("Ask about budget");
    expect((screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a held reply found by Try again: the box clears, Send reply is free, and the line says it was sent", async () => {
    serveFound("found", { id: "r1", kind: "comment", atSeconds: null, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c1" });
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const line = await screen.findByText(/the thread could not be read again\. Send reply waits until Try again/);
    expect(line.getAttribute("role")).toBe("alert");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, but the reply was sent. It is in the replies above.")).toBeTruthy();
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a held reply whose Try again read fails again keeps the line, the words and Try again", async () => {
    const reads = serveFound("fails", {});
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const line = await screen.findByText(/the thread could not be read again\. Send reply waits until Try again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    const still = screen.getByText(/the thread could not be read again\. Send reply waits until Try again/);
    await waitFor(() => expect((within(still).getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Thanks");
    expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
