// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { AskPipeline } from "../RemotePipeline";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
/** Supervisor round 62 (probe copied in): a follow-up typed while the pipeline Ask answered is kept; the asked box clears. */
describe("pipeline Ask: what was typed while it answered (supervisor round 62)", () => {
  it("keeps a follow-up typed while the answer was read (P4)", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(u).includes("ask-pipeline")) {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ answer: "Acme may slip.", citations: [], prospects: 3, capped: false }));
      }
      return new Response(JSON.stringify({ agents: [] }));
    }));
    render(<AskPipeline scope="mine" onOpen={() => {}} />);
    const box = screen.getByLabelText("Question about this pipeline");
    fireEvent.change(box, { target: { value: "Which deals may slip?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Question about this pipeline"), { target: { value: "And which have no next call?" } });
    await act(async () => { release!(); });
    await screen.findByText("Acme may slip.");
    const v = (screen.getByLabelText("Question about this pipeline") as HTMLInputElement).value;
    expect(v).toBe("And which have no next call?");
  });
  it("clears a box still holding the question asked", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(u).includes("ask-pipeline")) return new Response(JSON.stringify({ answer: "Acme may slip.", citations: [], prospects: 3, capped: false }));
      return new Response(JSON.stringify({ agents: [] }));
    }));
    render(<AskPipeline scope="mine" onOpen={() => {}} />);
    fireEvent.change(screen.getByLabelText("Question about this pipeline"), { target: { value: "Which deals may slip?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Acme may slip.");
    expect((screen.getByLabelText("Question about this pipeline") as HTMLInputElement).value).toBe("");
  });
});
