// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { FollowThroughPanel } from "../FollowThroughPanel";
import { RemoteConfinedContext } from "@/components/remote-sales/RemoteConfined";

// Tasks are the hub's. A Remote-Sales-only account (0586) can never open them, so its callbacks are listed without
// "Add to Tasks" or an "In Tasks" link (supervisor 2026-12-24); everyone else keeps both.
const wire = {
  available: true,
  remote: true,
  read: {
    id: "f1",
    repOutcome: null,
    suggested: null,
    callbacks: [
      { what: "Send the quote", due: null, quote: "send me the quote", seq: 1, atMs: null, taskId: null },
      { what: "Call back Friday", due: null, quote: "call me Friday", seq: 2, atMs: null, taskId: "t9" },
    ],
  },
};
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const load = () => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => wire })));

describe("FollowThroughPanel and Tasks", () => {
  it("a confined account sees the callbacks but no way into Tasks", async () => {
    load();
    render(
      <RemoteConfinedContext.Provider value>
        <FollowThroughPanel sessionId="s1" />
      </RemoteConfinedContext.Provider>,
    );
    expect(await screen.findByText("Send the quote")).toBeTruthy();
    expect(screen.getByText("Call back Friday")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to Tasks" })).toBeNull();
    expect(screen.queryByRole("link", { name: "In Tasks" })).toBeNull();
  });
  it("everyone else keeps Add to Tasks and the link to a task", async () => {
    load();
    render(<FollowThroughPanel sessionId="s1" />);
    expect(await screen.findByRole("button", { name: "Add to Tasks" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "In Tasks" }).getAttribute("href")).toBe("/dashboard/operations/t9");
  });
});
