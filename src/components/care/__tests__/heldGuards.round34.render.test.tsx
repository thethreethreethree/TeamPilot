// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 34 survivors in both chat widgets: the held box was pinned only through its disabled button, so the
 * send function's own guard (reached by Enter), the release after a later send that went in, and the embedded widget's
 * hold without Start new could each be removed with every test green.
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

const A = "Do you serve Austin?";
const B = "Do you serve Dallas?";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const msg = (id: string, body: string) => ({ id, authorType: "customer", body, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

type Widget = { name: string; key: string; mount: () => void; send: string };
const WIDGETS: Widget[] = [
  { name: "site chat widget", key: "elostate-care-session", mount: () => render(<CareChatWidget />), send: "Send message" },
  { name: "embedded widget", key: "care-widget-session:embed-9", mount: () => render(<CareEmbeddedWidget embedToken="embed-9" />), send: "Send" },
];

/** Each POST answers in turn from `answers` ("drop" = no answer); reading the thread after a dropped send fails. */
function serve(w: Widget, answers: Array<"drop" | "ok">) {
  localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { posts: [] as string[], dropped: false };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      const body = String((JSON.parse(String(init.body)) as { body?: string }).body ?? "");
      st.posts.push(body);
      const a = answers[st.posts.length - 1] ?? "ok";
      if (a === "drop") { st.dropped = true; throw new TypeError("Failed to fetch"); }
      st.dropped = false;
      return json({ messages: [msg("old", "My old question"), msg(`m${st.posts.length}`, body)] });
    }
    if (url === "/api/care/conversations/c1/messages") {
      if (st.dropped) return json({ error: "x" }, 500);
      return json({ messages: [msg("old", "My old question")] });
    }
    return json({});
  }));
  return st;
}

async function open(w: Widget) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  w.mount();
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  await screen.findByText("My old question");
  return () => screen.getByLabelText("Type your message") as HTMLTextAreaElement;
}
const sendBtn = (w: Widget) => screen.getByLabelText(w.send) as HTMLButtonElement;

describe.each(WIDGETS)("$name: a held box (cross-exam round 34)", (w) => {
  it("no answer and the thread cannot be read: the words come back held, with a line saying why", async () => {
    const st = serve(w, ["drop"]);
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    expect(st.posts).toEqual([A]);
    expect(sendBtn(w).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/may have posted, and the conversation could not be read to check\. Send waits until Try again reads it, so it is not sent twice\./);
  });

  it("Enter in the held box sends nothing more", async () => {
    const st = serve(w, ["drop"]);
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    fireEvent.keyDown(box(), { key: "Enter", code: "Enter" });
    await new Promise((r) => setTimeout(r, 30));
    expect(st.posts).toEqual([A]);
  });

  it("a later send that goes in frees the held words, so they can be sent once more on purpose", async () => {
    const st = serve(w, ["drop", "ok"]);
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    fireEvent.change(box(), { target: { value: B } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(st.posts).toEqual([A, B]));
    await waitFor(() => expect(box().value).toBe(""));
    fireEvent.change(box(), { target: { value: A } });
    expect(sendBtn(w).disabled).toBe(false);
  });
});

// Cross-exam round 35: the held line hid behind any error, so an upload refused while the words were held left Send off
// with no reason. It now hides only while the unsent line itself is on screen.
describe("site chat widget: the held line beside another error (cross-exam round 35)", () => {
  const w = WIDGETS[0]!;
  const HELD = "The server did not answer, so this message may have posted, and the conversation could not be read to check. Send waits until Try again reads it, so it is not sent twice.";
  it("an upload refused while held: the refusal shows and the held line still says why Send is off", async () => {
    const st = serve(w, ["drop"]);
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).endsWith("/upload/sign") ? json({ error: "That file type isn't allowed." }, 400) : base(url, init),
    );
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    expect(st.posts).toEqual([A]);
    // Said once, on the held line with its Try again (sweep 2026-12-25).
    expect(screen.getAllByText(HELD)).toHaveLength(1);
    const file = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(file, { target: { files: [new File(["x"], "a.exe", { type: "application/octet-stream" })] } });
    expect((await screen.findByText("That file type isn't allowed.")).getAttribute("role")).toBe("alert");
    expect(screen.getByText(HELD).closest("[role=alert]")).toBeTruthy();
    expect(sendBtn(w).disabled).toBe(true);
  });
});
