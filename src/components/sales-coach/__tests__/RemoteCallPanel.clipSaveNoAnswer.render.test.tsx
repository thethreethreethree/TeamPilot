// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Saving a clip to the library (supervisor round 28). Each save makes a new clip, and a save with no answer said
 * "Couldn't reach the server. Try again.", so trying again could put the same clip in the library twice. A save with no
 * answer (or a gateway page with no sentence) now looks for the clip in the library: found, it says so; not found, it
 * says the clip may have been saved and to check first, keeping the marks, title and note.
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
  cleanup();
  vi.unstubAllGlobals();
});

type Item = { sessionId: string; clip: { startMs: number; endMs: number; title: string } | null };

/** `save` answers the library add; `library` is what the library lists after it ("fail" for a failed read). */
function serve(save: () => Promise<Response>, library: Item[] | "fail") {
  const adds: unknown[] = [];
  let saved = false;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    if (url.endsWith("/stats")) return json(WIRE);
    if (url.includes("/trim")) return json({ trims: [] });
    if (url === "/api/coach/remote/library" && method === "POST") {
      adds.push(JSON.parse(String(init?.body)));
      saved = true;
      return save();
    }
    if (url.startsWith("/api/coach/remote/library?")) {
      if (saved && library === "fail") return json({ error: "Couldn't read the library." }, 500);
      return json({ folders: [], items: saved && library !== "fail" ? library : [] });
    }
    return json({});
  }));
  return adds;
}

async function markAndSave(title: string) {
  const { container } = render(<RemoteCallPanel sessionId="s1" />);
  await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
  const audio = container.querySelector("audio")!;
  fireEvent.click(screen.getByRole("button", { name: /Start a clip at 0:00/ }));
  Object.defineProperty(audio, "currentTime", { value: 5, configurable: true, writable: true });
  fireEvent.timeUpdate(audio);
  fireEvent.click(await screen.findByRole("button", { name: /End clip at 0:05/ }));
  fireEvent.change(screen.getByLabelText("Clip title"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Good close" } });
  fireEvent.click(screen.getByRole("button", { name: "Save clip to Mine" }));
}

const NO_ANSWER = "The server did not answer, so the clip may have been saved. Check the library before saving it again, so it is not saved twice.";

describe("RemoteCallPanel: a clip save with no answer", () => {
  it("not found in the library: says it may have been saved, never 'try again', and keeps the clip, title and note", async () => {
    const adds = serve(() => Promise.reject(new TypeError("Failed to fetch")), []);
    await markAndSave("Price objection");
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain(NO_ANSWER);
    expect(line.textContent).not.toMatch(/Try again/);
    expect((screen.getByLabelText("Clip title") as HTMLInputElement).value).toBe("Price objection");
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("Good close");
    expect(adds).toHaveLength(1);
  });

  it("a gateway page with no sentence is treated the same way, and so is an unreadable library", async () => {
    serve(() => Promise.resolve(new Response("<html>Gateway timeout</html>", { status: 504 })), "fail");
    await markAndSave("Price objection");
    expect((await screen.findByRole("alert")).textContent).toContain(NO_ANSWER);
  });

  it("found in the library: says it was saved and clears the marks", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")), [{ sessionId: "s1", clip: { startMs: 0, endMs: 5000, title: "Price objection" } }]);
    await markAndSave("Price objection");
    expect((await screen.findByRole("status")).textContent).toContain("The server did not answer, but the clip is in your library, so it was saved.");
    expect(screen.queryByLabelText("Clip title")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a different clip of the same call does not count as this one saved", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")), [{ sessionId: "s1", clip: { startMs: 0, endMs: 5000, title: "Another moment" } }]);
    await markAndSave("Price objection");
    expect((await screen.findByRole("alert")).textContent).toContain(NO_ANSWER);
  });

  it("a refusal in the route's words is said as it is", async () => {
    serve(() => json({ error: "Couldn't save the clip." }, 500), []);
    await markAndSave("Price objection");
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain("Couldn't save the clip.");
    expect(line.textContent).not.toContain("may have been saved");
  });
});
