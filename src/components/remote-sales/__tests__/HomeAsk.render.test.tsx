// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** C-AI-41: the home screens' Ask box opens the Assistant with the question (nothing asked before Ask); the pipeline ask
 *  asks a question it arrives with exactly once. */
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { HomeAsk } from "../HomeAsk";
import { AskPipeline } from "../RemotePipeline";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.push.mockReset();
});

describe("HomeAsk", () => {
  it("opens the Assistant with the question; too short does nothing", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<HomeAsk />);
    const box = screen.getByLabelText("Ask anything about your deals");
    fireEvent.change(box, { target: { value: "hi" } });
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: " which deals are stuck? " } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(nav.push).toHaveBeenCalledWith("/dashboard/remote-sales/assistant?q=which%20deals%20are%20stuck%3F");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("the pipeline ask asks an arriving question once", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      posts.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ answer: "Two deals.", citations: [], prospects: 4, capped: false }));
    }));
    const { rerender } = render(<AskPipeline scope="mine" onOpen={() => {}} initial="which deals are stuck?" />);
    expect(await screen.findByText(/Two deals\./)).toBeTruthy();
    rerender(<AskPipeline scope="mine" onOpen={() => {}} initial="which deals are stuck?" />);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ question: "which deals are stuck?", scope: "mine", history: [] });
  });
});
