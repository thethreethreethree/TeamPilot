// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * 0592: a conversation start whose answer was lost left an empty conversation behind, and the next press made another.
 * Both widgets now send the same start id again after a lost answer or a server error, so the route answers with the
 * first conversation. Only a start that answers with its conversation drops the id (cross-exam round 38, D2).
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, retryCall: () => {}, permissionDeniedSteps: null, active: false, start: () => {}, stop: () => {} }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** Each start answers with the next of `starts`; returns the start ids sent. */
function serve(starts: Array<"drop" | "cut" | number>, sends: number[] = []) {
  const ids: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url === "/api/care/conversations" && init?.method === "POST") {
      ids.push(String(JSON.parse(init.body ?? "{}").requestId));
      const a = starts.shift() ?? 200;
      if (a === "drop") return Promise.reject(new TypeError("Failed to fetch"));
      if (a === "cut") return Promise.resolve(new Response('{"conversationId":"c1","sessio', { status: 200 }));
      if (a !== 200) return json({ error: "No." }, a);
      return json({ conversationId: "c1", sessionToken: "t1" });
    }
    if (url.endsWith("/messages") && init?.method === "POST") {
      const st = sends.shift();
      if (st) return json({ error: "Conversation not found" }, st);
      return json({ messages: [{ id: "m1", authorType: "customer", body: "hello", createdAt: "2026-12-25T00:00:00Z" }] });
    }
    return json({ messages: [] });
  }));
  return ids;
}

const widgets = [
  ["site widget", () => render(<CareChatWidget />), "Send message"],
  ["embedded widget", () => render(<CareEmbeddedWidget embedToken="embed-1" />), "Send"],
] as const;

describe.each(widgets)("%s: starting a conversation", (_name, mount, sendLabel) => {
  async function typeAndSend() {
    mount();
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.click(screen.getByLabelText(sendLabel));
    return box;
  }

  it("a start with no answer sends the same id again on the next press", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ids = serve(["drop", 200]);
    const box = await typeAndSend();
    expect(await screen.findByText(/Couldn't reach the server/)).toBeTruthy();
    if (box.value !== "hello") fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.click(screen.getByLabelText(sendLabel));
    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[0]).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(ids[1]).toBe(ids[0]);
  });

  it("a server error, a 408, a refusal and a cut-off answer all keep the id; a start that answers drops it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ids = serve([502, 408, 429, "cut", 200]);
    const box = await typeAndSend();
    for (let i = 1; i < 5; i += 1) {
      await waitFor(() => expect(ids).toHaveLength(i));
      await screen.findByText(/Couldn't start a conversation|Couldn't reach the server/);
      if (box.value !== "hello") fireEvent.change(box, { target: { value: "hello" } });
      fireEvent.click(screen.getByLabelText(sendLabel));
    }
    await waitFor(() => expect(ids).toHaveLength(5));
    expect(new Set(ids).size).toBe(1);
    await screen.findByText("hello");
  });

  it("after a start that answered, the next conversation in the same window gets a new id", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The first conversation is gone by the time the message is sent (404), so a second one is started.
    const ids = serve([200, 200], [404]);
    const box = await typeAndSend();
    await waitFor(() => expect(ids.length).toBeGreaterThanOrEqual(1));
    // The site widget starts again on its own; the embedded one on the next press.
    await new Promise((r) => setTimeout(r, 50));
    if (ids.length < 2) {
      if (box.value !== "hello") fireEvent.change(box, { target: { value: "hello" } });
      fireEvent.click(screen.getByLabelText(sendLabel));
    }
    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[1]).not.toBe(ids[0]);
  });
});
