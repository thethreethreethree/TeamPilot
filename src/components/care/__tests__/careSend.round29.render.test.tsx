// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 29 — the C.A.R.E send read-back.
 *  1. The messages route answers 500 {"saved":true} once the words are saved. Neither widget reads `saved`: both throw
 *     it away and ask the thread instead. When that read fails too (the failure after the save is most often the
 *     database, and the read uses the same database), kept is null and the words go back in the box, though the server
 *     said in so many words that it kept them.
 *  2. "Start a new conversation" is not disabled while a send is in flight. A send left unanswered settles AFTER the
 *     reset against the old conversation and puts the old thread back on screen, under no session.
 * Each `it.fails` passes while the defect is present.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {}, voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, permissionDeniedSteps: null }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";

const KEY = "elostate-care-session";
const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const msg = (id: string, body = WORDS) => ({ id, authorType: "customer", body, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("round 29: the server's own 'saved' is thrown away", () => {
  it("chat widget: 500 {saved:true} and a failed read-back — the words should stay sent, not go back in the box", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return json({ saved: true }, 500); }
      if (url.endsWith("/messages")) return json({ error: "Couldn't load messages." }, 500);
      return json({});
    }));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send message"));
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe("");
  });

  it("embedded widget: 500 {saved:true} and a failed read-back — the words should stay sent", async () => {
    const TOKEN = "embed-1";
    localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return json({ saved: true }, 500); }
      if (url.endsWith("/messages")) return json({ error: "Couldn't load messages." }, 500);
      return json({});
    }));
    render(<CareEmbeddedWidget embedToken={TOKEN} />);
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe("");
  });
});

describe("round 29: a session change mid-send", () => {
  it("chat widget: Start new during an unanswered send — the old thread must not come back on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let answerPost: (r: Response) => void = () => {};
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
        posted += 1;
        return new Promise<Response>((res) => { answerPost = res; });
      }
      if (url === "/api/care/conversations/c1/messages") {
        return json({ messages: posted ? [msg("old", "My old private question"), msg("new")] : [msg("old", "My old private question")] });
      }
      return json({});
    }));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    await screen.findByText("My old private question");
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send message"));
    await waitFor(() => expect(posted).toBe(1));
    // Mid-send: start a fresh conversation.
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(screen.queryByText("My old private question")).toBeNull());
    // The old send now ends with a gateway page.
    answerPost(new Response("<html>", { status: 504 }));
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByText("My old private question")).toBeNull();
  });
});

describe("round 30: the embedded widget, a session change mid-send (cross-exam round 30, M37)", () => {
  it("Start new while the thread is read back after a gateway page: the old thread does not come back on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const TOKEN = "embed-2";
    localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let answerReadBack: (r: Response) => void = () => {};
    let posted = 0;
    let readBacks = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
        posted += 1;
        return Promise.resolve(new Response("<html>", { status: 504 }));
      }
      if (url === "/api/care/conversations/c1/messages") {
        if (!posted) return json({ messages: [msg("old", "My old private question")] });
        // The read-back after the gateway page is held until the visitor has started a new conversation.
        readBacks += 1;
        return new Promise<Response>((res) => { answerReadBack = res; });
      }
      return json({});
    }));
    render(<CareEmbeddedWidget embedToken={TOKEN} />);
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    await screen.findByText("My old private question");
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(readBacks).toBe(1));
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(screen.queryByText("My old private question")).toBeNull());
    answerReadBack(new Response(JSON.stringify({ messages: [msg("old", "My old private question"), msg("new")] }), { status: 200 }));
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByText("My old private question")).toBeNull();
    expect(box.value).toBe("");
  });
});

const { uploadToSignedUrl } = vi.hoisted(() => ({ uploadToSignedUrl: vi.fn(async () => ({ error: null })) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl }) } }) }));

describe("round 29: the visitor's file upload with no answer", () => {
  it("chat widget: the finalize POST (which posts the file to the thread) answered by a gateway page is not 'Upload failed — please try again.'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let finalized = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/upload/sign")) return json({ storagePath: "co/c1/a.pdf", token: "tok" });
      if (url.endsWith("/upload") && init?.method === "POST") { finalized += 1; return Promise.resolve(new Response("<html>504</html>", { status: 504 })); }
      if (url.endsWith("/messages")) return json({ messages: [] });
      return json({});
    }));
    const { container } = render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    await screen.findByLabelText("Type your message");
    const input = container.ownerDocument.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(finalized).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Upload failed — please try again\./)).toBeNull();
  });
});

describe("round 29: the visitor's file upload, finalize with no answer at all", () => {
  it("says the file may have been added and reads the thread again; a failure before finalize still says try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let reads = 0;
    let signFails = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/upload/sign")) return signFails ? Promise.reject(new TypeError("Failed to fetch")) : json({ storagePath: "co/c1/a.pdf", token: "tok" });
      if (url.endsWith("/upload") && init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      if (url.endsWith("/messages")) { reads += 1; return json({ messages: [] }); }
      return json({});
    }));
    const { container } = render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    await screen.findByLabelText("Type your message");
    const input = container.ownerDocument.querySelector('input[type="file"]') as HTMLInputElement;
    const before = reads;
    fireEvent.change(input, { target: { files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText(/your file may have been added/)).toBeTruthy();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    signFails = true;
    fireEvent.change(input, { target: { files: [new File(["%PDF"], "b.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("Couldn't reach the server. Please try again.")).toBeTruthy();
  });
});
