// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const role = vi.hoisted(() => ({ manager: false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => role.manager }));
vi.mock("../RemotePipeline", () => ({ AskPipeline: ({ scope, initial }: { scope: string; initial?: string }) => <p>Pipeline ask: {scope}{initial ? ` · first question: ${initial}` : ""}</p> }));
vi.mock("../AskAccounts", () => ({ AskAccounts: ({ scope }: { scope: string }) => <p>Accounts ask: {scope}</p> }));
import { RemoteAssistant } from "../RemoteAssistant";

/** C-AI-28: one page to ask across pipeline or accounts (Mine / Team for managers) and the questions saved on calls. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  role.manager = false;
});
const serve = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("RemoteAssistant", () => {
  it("C-AI-41: a question from a home screen (?q=) is handed to your own pipeline ask, not the team's", async () => {
    role.manager = true;
    serve(200, { available: true, chats: [] });
    window.history.pushState({}, "", "/dashboard/remote-sales/assistant?q=which%20deals%20are%20stuck%3F");
    render(<RemoteAssistant />);
    expect(await screen.findByText("Pipeline ask: mine · first question: which deals are stuck?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    expect(screen.getByText("Pipeline ask: team")).toBeTruthy();
    window.history.pushState({}, "", "/");
  });
  it("switches between pipeline and accounts; a rep asks about their own only", async () => {
    serve(200, { available: true, chats: [] });
    render(<RemoteAssistant />);
    expect(screen.getByText("Pipeline ask: mine")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Whose" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    expect(screen.getByText("Accounts ask: mine")).toBeTruthy();
    expect(await screen.findByText(/None yet/)).toBeTruthy();
  });
  it("a manager can ask across the team", () => {
    role.manager = true;
    serve(200, { available: true, chats: [] });
    render(<RemoteAssistant />);
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    expect(screen.getByText("Pipeline ask: team")).toBeTruthy();
  });
  it("lists saved call questions linking to the call; a failed read is said", async () => {
    serve(200, { available: true, chats: [
      { id: "c1", title: "How did I handle price?", sessionIds: ["s1"], createdAt: "2026-12-10T10:00:00Z" },
      { id: "c2", title: "What do they want?", sessionIds: ["s2", "s3"], createdAt: "2026-12-09T10:00:00Z" },
    ] });
    render(<RemoteAssistant />);
    expect((await screen.findByText("How did I handle price?")).closest("a")!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(screen.getByText(/2 calls/)).toBeTruthy();
    cleanup();
    serve(200, { available: false });
    render(<RemoteAssistant />);
    expect(await screen.findByText(/Couldn.t load your saved questions/)).toBeTruthy();
    // Try again reads the list again (2026-12-24 sweep).
    serve(200, { available: true, chats: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/None yet/)).toBeTruthy();
  });
  it("C-AI-32: typing searches your saved questions and answers; no match is said", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify({ available: true, chats: String(u).includes("q=") ? [] : [{ id: "c1", title: "Budget?", sessionIds: ["s1"], createdAt: "2026-12-01T00:00:00Z" }] }));
    }));
    render(<RemoteAssistant />);
    expect(await screen.findByRole("link", { name: "Budget?" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search your saved questions"), { target: { value: "50% off" } });
    expect(await screen.findByText(/No saved question or answer mentions “50% off”/, {}, { timeout: 2000 })).toBeTruthy();
    expect(urls.at(-1)).toBe("/api/coach/remote/ask?recent=1&q=50%25%20off");
  });
});
