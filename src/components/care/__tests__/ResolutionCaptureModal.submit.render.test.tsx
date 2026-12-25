// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: ReactNode }) => children }));
import { ResolutionCaptureModal } from "../ResolutionCaptureModal";

/**
 * Capture & resolve says what happened (2026-12-24): no answer had no catch and said nothing. A resolution is permanent,
 * so no answer (or a failure with no sentence) says it may have been saved, rather than inviting a second capture.
 */
const MAY = "The server did not answer, so this resolution may have been saved. Close this and check the conversation before capturing it again, so it is not saved twice.";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function captureWith(post: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(post));
  const onCaptured = vi.fn();
  render(<ResolutionCaptureModal conversationId="c1" open onClose={() => {}} onCaptured={onCaptured} />);
  fireEvent.change(screen.getByLabelText("What was the actual issue?"), { target: { value: "Refund was stuck in review" } });
  fireEvent.change(screen.getByLabelText("What worked?"), { target: { value: "Escalated to billing lead" } });
  fireEvent.click(screen.getByRole("button", { name: /Capture & resolve/ }));
  await settle();
  return onCaptured;
}

describe("Capture & resolve", () => {
  it("no answer says the resolution may have been saved, and keeps what was written", async () => {
    const onCaptured = await captureWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(screen.getByText(MAY)).toBeTruthy();
    expect(onCaptured).not.toHaveBeenCalled();
    expect((screen.getByLabelText("What worked?") as HTMLTextAreaElement).value).toBe("Escalated to billing lead");
  });

  it("a gateway failure with no sentence says the same", async () => {
    await captureWith(async () => new Response("<html>504</html>", { status: 504 }));
    expect(screen.getByText(MAY)).toBeTruthy();
  });

  it("a refusal with a sentence says the sentence", async () => {
    await captureWith(async () => new Response(JSON.stringify({ error: "This conversation is already resolved." }), { status: 409 }));
    expect(screen.getByText("This conversation is already resolved.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Capture & resolve/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it.each([
    ["no answer", async () => { throw new TypeError("Failed to fetch"); }],
    ["a gateway page", async () => new Response("<html>504</html>", { status: 504 })],
  ] as Array<[string, () => Promise<Response>]>)("after %s, Capture stays off until the words change, so a second press cannot save it twice", async (_l, post) => {
    await captureWith(post);
    const button = screen.getByRole("button", { name: /Capture & resolve/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    await settle();
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("What worked?"), { target: { value: "Escalated to the billing lead" } });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await settle();
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
  });
});
