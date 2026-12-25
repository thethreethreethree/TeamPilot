// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** The mention list's team read: a failure said to reload, which lost the comment being written; Try again keeps it (2026-12-24). */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => true,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));
import { RemoteCallComments } from "../RemoteCallComments";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

describe("RemoteCallComments: the teammates read", () => {
  it("Try again reads the team once more and keeps the comment being written", async () => {
    let teamOk = false;
    const f = vi.fn((url: string) => {
      if (url.startsWith(READ)) return json({ moments: [], viewerId: "mgr", pitchId: null, repId: "rep1" });
      if (url === "/api/team") return teamOk ? json({ members: [{ id: "rep1", full_name: "Rae" }, { id: "mgr", full_name: "Max" }] }) : json({}, false);
      return json({}, false);
    });
    vi.stubGlobal("fetch", f);
    render(<RemoteCallComments sessionId="s1" />);
    const box = (await screen.findByPlaceholderText("What should the rep hear here?")) as HTMLTextAreaElement;
    expect(await screen.findByText(/Couldn't load your teammates, so no one can be mentioned right now\./)).toBeTruthy();
    expect(screen.queryByText(/Reload to try again/)).toBeNull();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    teamOk = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Mention \(they.re notified\)/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^@Rae/ })).toBeTruthy();
    expect(screen.queryByText(/Couldn't load your teammates/)).toBeNull();
    expect((screen.getByPlaceholderText("What should the rep hear here?") as HTMLTextAreaElement).value).toBe("Ask about budget");
    expect(f.mock.calls.filter((c) => c[0] === "/api/team")).toHaveLength(2);
  });
});
