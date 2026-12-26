// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";
import { CALL_QUICK_START } from "@/lib/coach/remote/promptLibrary";

/** C-CI-27: a call's Ask shows three quick-start chips while empty; one click asks it; they go once a chat starts. */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("Ask coach quick-start", () => {
  it("a chip asks its prompt in one click, then the thread replaces the chips", async () => {
    const f = vi.fn(async (url: string, _i?: RequestInit) =>
      String(url).includes("/ask-coach")
        ? new Response(JSON.stringify({ answer: "Two things went well.", chatId: "c1", citations: [] }))
        : new Response(JSON.stringify({ available: true, chats: [] })),
    );
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    expect(CALL_QUICK_START).toHaveLength(3);
    for (const p of CALL_QUICK_START) expect(screen.getByRole("button", { name: p.title })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: CALL_QUICK_START[0]!.title }));
    await waitFor(() => expect(screen.getByText(/Two things went well/)).toBeTruthy());
    const call = f.mock.calls.find((c) => String(c[0]).includes("/ask-coach"))!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ question: CALL_QUICK_START[0]!.text });
    expect(screen.queryByRole("button", { name: CALL_QUICK_START[1]!.title })).toBeNull();
  });
});
