// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Batch G (2026-12-24): every refusal and a cut-off answer said "Jeff couldn't reach the server", which sent people to
 * check a connection that was fine. Each now says what happened, and the question is always back in the box.
 */
vi.mock("../LearningBulb", () => ({ LearningBulb: () => null }));
const mode = vi.hoisted(() => ({ askJeffContext: { feature: "Pipeline" }, closeAskJeff: () => {} }));
vi.mock("../LearningModeProvider", () => ({ useLearningMode: () => mode }));
Element.prototype.scrollIntoView = vi.fn();
import { AskJeffPanel } from "../AskJeffPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ask(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(answer));
  render(<AskJeffPanel />);
  const box = screen.getByLabelText("Ask Jeff about this feature") as HTMLInputElement;
  fireEvent.change(box, { target: { value: "What is a stage?" } });
  fireEvent.click(screen.getByLabelText("Send message to Jeff"));
  const line = (await screen.findByRole("alert")).textContent ?? "";
  return { line, box };
}

describe("Ask Jeff says why a question was not answered", () => {
  it.each([
    ["an ended sign-in", () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }), /^Your sign-in has ended\. Sign in again\. Your question is back in the box\.$/],
    ["a limit", () => new Response(JSON.stringify({ error: "Too many questions. Try again in a minute." }), { status: 429 }), /^Too many questions\. Try again in a minute\. Your question is back in the box\.$/],
    ["a refusal with no words", () => new Response("", { status: 502 }), /^Jeff couldn't answer that\. Your question is back in the box\.$/],
    ["an answer cut off on the way", () => new Response('{"answer":"Here is', { status: 200 }), /^Jeff's answer was cut off on the way\. Your question is back in the box\.$/],
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch")), /couldn't reach the server/],
  ])("%s", async (_name, answer, want) => {
    const { line, box } = await ask(async () => answer());
    expect(line).toMatch(want);
    expect(box.value).toBe("What is a stage?");
    expect(screen.queryByText("What is a stage?")).toBeNull();
  });
});
