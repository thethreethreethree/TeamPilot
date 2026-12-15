// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Audit 2026-12-15: the embedded widget reloads its config on window focus and every 5 minutes. A passing failure on
 * one of those reloads (a 500, a dropped connection) replaced the whole working chat with an error box until a later
 * reload succeeded — a customer who switched tabs mid-conversation lost the chat. Pinned: a passing reload failure
 * keeps the widget; a first-load failure and a real refusal (origin not authorized) still show the error.
 */
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const OK = { ok: true, widget: { color: "#22C55E", greeting: "Hi", aiName: "Jeff" } };

/** Bootstrap answers in order; later calls repeat the last. */
function bootstrapSequence(answers: Array<() => Promise<Response>>) {
  let i = 0;
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.startsWith("/api/care/widget/bootstrap")) return answers[Math.min(i++, answers.length - 1)]!();
    return json({ messages: [] });
  }));
}

async function refocus() {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 0));
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Embedded care widget — a config reload that fails", () => {
  it("keeps the working chat when a reload gets a server error", async () => {
    bootstrapSequence([() => json(OK), () => json({ ok: false }, 500)]);
    render(<CareEmbeddedWidget embedToken="tok" />);
    await screen.findByLabelText("Open support chat");
    await refocus();
    expect(screen.queryByLabelText("Open support chat")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the working chat when a reload cannot reach the server", async () => {
    bootstrapSequence([() => json(OK), () => Promise.reject(new TypeError("Failed to fetch"))]);
    render(<CareEmbeddedWidget embedToken="tok" />);
    await screen.findByLabelText("Open support chat");
    await refocus();
    expect(screen.queryByLabelText("Open support chat")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("still shows the error when the first load fails", async () => {
    bootstrapSequence([() => json({ ok: false }, 500)]);
    render(<CareEmbeddedWidget embedToken="tok" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't load the widget");
  });

  it("still shows the refusal when a reload says the domain is no longer authorized", async () => {
    bootstrapSequence([() => json(OK), () => json({ ok: false, reason: "origin_rejected" }, 403)]);
    render(<CareEmbeddedWidget embedToken="tok" />);
    await screen.findByLabelText("Open support chat");
    await refocus();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("isn't authorized");
  });
});
