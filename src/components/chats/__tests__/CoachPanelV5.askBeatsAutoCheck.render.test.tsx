// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";

/**
 * Supervisor round 22: Ask pressed within 1.5 seconds of typing. The automatic check still waiting on its pause landed
 * afterwards, cancelled the Ask and reset the thread, or went quiet on a draft that needs no change. Asking is now the
 * check for that draft.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const fine = {
  response: {
    classification: "good",
    needsImprovement: false,
    affirmation: "This reads clearly and asks for one thing.",
    conversationStarters: ["Is Friday realistic?"],
  },
};

describe("Ask straight after typing", () => {
  it("the automatic check does not run afterwards, and the Ask's answer stays", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).mode);
      return new Response(JSON.stringify(fine), { status: 200 });
    }));
    const props = { draft: "Could we move the launch to Friday?", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    await wait(200);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await wait(50);
    expect(screen.getByText("This reads clearly and asks for one thing.")).toBeTruthy();
    await wait(1700);
    expect(calls).toEqual(["ask"]);
    expect(screen.getByText("This reads clearly and asks for one thing.")).toBeTruthy();
  });

  it("a draft changed after the Ask is checked automatically again", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).mode);
      return new Response(JSON.stringify(fine), { status: 200 });
    }));
    const props = { contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} draft="Could we move the launch to Friday?" askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} draft="Could we move the launch to Friday?" askCoachToken={1} />);
    await wait(50);
    rerender(<CoachPanelV5 {...props} draft="Could we move the launch to Monday instead?" askCoachToken={1} />);
    await wait(1700);
    expect(calls).toEqual(["ask", "auto"]);
  });
});
