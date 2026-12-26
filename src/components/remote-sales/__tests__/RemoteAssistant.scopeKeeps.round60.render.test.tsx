// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteAssistant } from "../RemoteAssistant";

/** Cross-exam round 60: Mine → Team → Mine keeps the answer and never asks the ?q= question a second time. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("the assistant's scopes (round 60)", () => {
  it("a manager's ?q= answer is asked once and is still there after Team then Mine", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/assistant?q=Which%20deals%20slip%3F");
    const posts: Array<{ question: string; scope: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(url) === "/api/coach/remote/ask-pipeline") {
        const b = JSON.parse(String(init.body));
        posts.push({ question: b.question, scope: b.scope });
        return new Response(JSON.stringify({ answer: `Answer ${posts.length}`, citations: [], prospects: 3 }));
      }
      return new Response(JSON.stringify({ available: true, chats: [] }));
    }));
    render(<RemoteAssistant />);
    expect(await screen.findByText("Answer 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    expect(screen.getByText("Answer 1").closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toHaveLength(1);
    expect(screen.getByText("Answer 1").closest("[hidden]")).toBeNull();
  });
});
