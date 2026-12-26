// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Saving a clip (sweep 2026-12-25). A clip save with no answer that was not seen in the library left Save clip live
 * with the same clip, so one more press saved it twice. A note or title typed while a save was out was wiped when it
 * answered.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel } from "../RemoteCallPanel";

const WIRE = {
  remote: true, measurable: true, estimated: false, untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] }, averages: null,
  audioUrl: "https://example.test/a.mp3", audioPreparing: false, audioUnchecked: false,
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

function serve(save: () => Promise<Response>) {
  const st = { adds: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (url.endsWith("/stats")) return json(WIRE);
    if (url.includes("/trim")) return json({ trims: [] });
    if (url === "/api/coach/remote/library" && method === "POST") {
      st.adds += 1;
      return new Promise<Response>((resolve, reject) => { st.release = () => save().then(resolve, reject); });
    }
    if (url.startsWith("/api/coach/remote/library?")) return json({ folders: [], items: [] });
    return json({});
  }));
  return st;
}

const saveBtn = () => screen.getByRole("button", { name: "Save clip to Mine" }) as HTMLButtonElement;
async function mark(title: string) {
  const { container } = render(<RemoteCallPanel sessionId="s1" />);
  await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
  const audio = container.querySelector("audio")!;
  fireEvent.click(screen.getByRole("button", { name: /Start a clip at 0:00/ }));
  Object.defineProperty(audio, "currentTime", { value: 5, configurable: true, writable: true });
  fireEvent.timeUpdate(audio);
  fireEvent.click(await screen.findByRole("button", { name: /End clip at 0:05/ }));
  fireEvent.change(screen.getByLabelText("Clip title"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Good close" } });
}

describe("RemoteCallPanel: clip holds and what was typed", () => {
  it("no answer and not in the library: Save clip reads Save clip again anyway until the title changes", async () => {
    const st = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    await mark("Price objection");
    fireEvent.click(saveBtn());
    await act(async () => { st.release(); });
    await screen.findByText(/this clip is not in your library read just now/);
    expect(screen.queryByRole("button", { name: "Save clip to Mine" })).toBeNull();
    expect(st.adds).toBe(1);
    fireEvent.change(screen.getByLabelText("Clip title"), { target: { value: "Price objection, take two" } });
    expect(saveBtn().disabled).toBe(false);
  });

  it("a note typed while Listen later saved is kept when it answers", async () => {
    const st = serve(() => json({ ok: true }));
    await mark("Price objection");
    fireEvent.click(screen.getByRole("button", { name: /Listen later/ }));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Ask about the second line" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Added to “Listen later”/);
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("Ask about the second line");
  });

  it("Listen later that answers clears a note that was not changed", async () => {
    const st = serve(() => json({ ok: true }));
    await mark("Price objection");
    fireEvent.click(screen.getByRole("button", { name: /Listen later/ }));
    await act(async () => { st.release(); });
    await screen.findByText(/Added to “Listen later”/);
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("");
  });

  it("a note typed while the clip saved is kept when it answers", async () => {
    const st = serve(() => json({ ok: true }));
    await mark("Price objection");
    fireEvent.click(saveBtn());
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Ask about the second line" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Saved to your library/);
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("Ask about the second line");
  });

  it("a clip retitled while it saved keeps its marks and the new title", async () => {
    const st = serve(() => json({ ok: true }));
    await mark("Price objection");
    fireEvent.click(saveBtn());
    fireEvent.change(screen.getByLabelText("Clip title"), { target: { value: "Price objection, handled" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Saved to your library/);
    expect((screen.getByLabelText("Clip title") as HTMLInputElement).value).toBe("Price objection, handled");
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("");
  });
});
