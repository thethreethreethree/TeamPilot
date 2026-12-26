// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { sseResponse } from "@/test/sse";
import { FormulateResponseModal } from "../FormulateResponseModal";
import { GuideMyResponseModal } from "../GuideMyResponseModal";
import type { ChatTopic } from "@/lib/data/chats";

/**
 * Cross-exam round 60: Formulate's composed draft and Sharpen's suggestion are paid answers that neither route saves, so
 * an update reload threw them away and opening the tool again paid again. Each is now marked while shown in full; part
 * of a stream, a control-window answer and a failure are not marked, and nothing is once the modal closes.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const topic = { id: "t1", title: "Launch", description: null } as unknown as ChatTopic;
const marked = () => document.querySelector('[data-unsent="result"]') !== null;
const serve = (res: () => Response) => vi.stubGlobal("fetch", vi.fn(async () => res()));

async function compose() {
  const boxes = screen.getAllByPlaceholderText("Plain language — what you actually think.");
  boxes.forEach((b) => fireEvent.change(b, { target: { value: "A real answer of some length." } }));
  fireEvent.click(screen.getByRole("button", { name: /Compose/ }));
}

describe("Formulate: the composed draft is marked while shown (cross-exam round 60)", () => {
  it("a finished draft is marked, and unmarked once the modal closes", async () => {
    serve(() => sseResponse([["delta", { text: "Here is my fuller reply." }], ["done", {}]]));
    const view = render(<FormulateResponseModal topic={topic} recent={[]} onClose={vi.fn()} onCompose={vi.fn()} />);
    expect(marked()).toBe(false);
    await compose();
    expect(await screen.findByText("Here is my fuller reply.")).toBeTruthy();
    await waitFor(() => expect(marked()).toBe(true));
    view.unmount();
    expect(marked()).toBe(false);
  });

  it("a control-window answer is not marked", async () => {
    serve(() => sseResponse([["gate", { reason: "control window" }], ["done", {}]]));
    render(<FormulateResponseModal topic={topic} recent={[]} onClose={vi.fn()} onCompose={vi.fn()} />);
    await compose();
    expect(await screen.findByText(/Guidance suppressed/)).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("Re-compose drops the mark with the draft", async () => {
    serve(() => sseResponse([["delta", { text: "Here is my fuller reply." }], ["done", {}]]));
    render(<FormulateResponseModal topic={topic} recent={[]} onClose={vi.fn()} onCompose={vi.fn()} />);
    await compose();
    await screen.findByText("Here is my fuller reply.");
    await waitFor(() => expect(marked()).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Re-compose" }));
    expect(marked()).toBe(false);
  });
});

describe("Sharpen: the suggestion is marked while shown (cross-exam round 60)", () => {
  it("a finished suggestion is marked, and unmarked once the modal closes", async () => {
    serve(() => sseResponse([["delta", { text: "Could we agree on Friday?" }], ["done", {}]]));
    const view = render(<GuideMyResponseModal draft="can we do friday" topic={topic} recent={[]} onClose={vi.fn()} onAccept={vi.fn()} />);
    expect(await screen.findByText("Could we agree on Friday?")).toBeTruthy();
    await waitFor(() => expect(marked()).toBe(true));
    view.unmount();
    expect(marked()).toBe(false);
  });

  it("a failure is not marked", async () => {
    serve(() => new Response(JSON.stringify({ error: "The coach is unavailable." }), { status: 503 }));
    render(<GuideMyResponseModal draft="can we do friday" topic={topic} recent={[]} onClose={vi.fn()} onAccept={vi.fn()} />);
    expect(await screen.findByText("The coach is unavailable.")).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("a control-window answer is not marked", async () => {
    serve(() => sseResponse([["gate", { reason: "control window" }], ["done", {}]]));
    render(<GuideMyResponseModal draft="can we do friday" topic={topic} recent={[]} onClose={vi.fn()} onAccept={vi.fn()} />);
    expect(await screen.findByText(/Guidance suppressed/)).toBeTruthy();
    expect(marked()).toBe(false);
  });
});
