// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * A file in the website chat whose link cannot be fetched (2026-12-24). Before, the visitor saw only the file's name,
 * with no download and no word, and no answer was an unhandled rejection. Pinned: it says it could not open the file,
 * offers Try again, and Try again shows the download once the link comes back.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const FILE_MSG = { id: "m1", authorType: "agent", body: "invoice.pdf", createdAt: "2026-12-24T00:00:00Z", kind: "attachment", mediaUrl: "assets-v1://f1", mediaType: "application/pdf" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function stub(file: () => Promise<Response>) {
  localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.includes("/file/f1")) return file();
    if (url.includes("/messages")) return json({ messages: [FILE_MSG] });
    return json({});
  }));
}

describe("Care chat widget — a file whose link cannot be fetched", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a refusal", () => json({ error: "nope" }, 500)],
    ["an answer with no link", () => json({ downloadUrl: null })],
  ] as Array<[string, () => Promise<Response>]>)("%s: says it could not open the file, with Try again", async (_l, answer) => {
    stub(answer);
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    expect((await screen.findByText(/Couldn.t open this file/)).textContent).toContain("Try again");
    expect(screen.queryByText("Download")).toBeNull();
  });

  it("Try again shows the download once the link comes back", async () => {
    let n = 0;
    stub(() => (++n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : json({ downloadUrl: "https://files.example/f1", title: "invoice.pdf", mimeType: "application/pdf" })));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect((await screen.findByText("Download")).getAttribute("href")).toBe("https://files.example/f1");
    expect(screen.queryByText(/Couldn.t open this file/)).toBeNull();
  });
});
