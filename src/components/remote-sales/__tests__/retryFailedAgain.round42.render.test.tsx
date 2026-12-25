// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 42: a Try again whose read failed again changed nothing on screen, so a screen reader heard nothing and
 * the person could not tell it had been tried. Each line now says " It still did not load." after a second failure,
 * and a reply that turns out to have been sent is announced as news (status), not as a failure (alert).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";
import { TopicSections } from "../TopicSections";
import { TopicGroups } from "../TopicGroups";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
const base = { id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null };

function serveComments(readsAfterFirst: "fail" | { extra: Record<string, unknown> }) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.startsWith(READ)) {
      reads += 1;
      if (reads > 1 && readsAfterFirst === "fail") throw new TypeError("Failed to fetch");
      const moments = reads === 1 || readsAfterFirst === "fail" ? [base] : [base, readsAfterFirst.extra];
      return new Response(JSON.stringify({ moments, viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
    }
    if (init?.method === "POST") throw new TypeError("Failed to fetch");
    if (url === "/api/team") return new Response(JSON.stringify({ members: [] }));
    return new Response("{}", { status: 500 });
  }));
}

describe("a Try again that fails again says so (review round 42)", () => {
  it("a held comment", async () => {
    serveComments("fail");
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.change(await screen.findByPlaceholderText("What should the rep hear here?"), { target: { value: "Ask about budget" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    const line = await screen.findByText(/the comments could not be read again\. The Save buttons wait until Try again reads them/);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toContain("It still did not load."));
  });

  it("a held reply", async () => {
    serveComments("fail");
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const line = await screen.findByText(/the thread could not be read again\. Send reply waits until Try again reads it/);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toContain("It still did not load."));
  });

  it("a reply found to have been sent is a status, not an alert", async () => {
    serveComments({ extra: { id: "r9", kind: "comment", atSeconds: 0, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c1" } });
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    const line = await screen.findByText("The server did not answer, but the reply was sent. It is in the replies above.");
    expect(line.getAttribute("role")).toBe("status");
  });

  it("topic sections that never loaded", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      reads += 1;
      if (reads <= 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ sections: null, hasTranscript: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    const line = await screen.findByText(/Couldn.t load this call.s topic sections\./);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("It still did not load."));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Show topic sections/ })).toBeTruthy();
    expect(line.isConnected).toBe(false);
  });

  it("topics for a new group that failed twice", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("candidates=1")) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ canManage: true, groups: [] }));
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /Make a group/ }));
    await screen.findByText("Couldn't load the topics.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/Couldn.t load the topics\./).textContent).toContain("It still did not load."));
  });
});
