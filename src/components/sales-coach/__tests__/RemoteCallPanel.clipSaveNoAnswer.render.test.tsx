// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";

/**
 * Saving a clip to the library (supervisor round 28). Each save makes a new clip, and a save with no answer said
 * "Couldn't reach the server. Try again.", so trying again could put the same clip in the library twice. A save with no
 * answer (or a gateway page with no sentence) now looks for the clip in the library: found, it says so; not found, it
 * says so from the library read ("Save clip again anyway" when read, Try again when it could not be read), keeping the
 * marks, title and note (supervisor round 39, broken 2).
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

const NOT_SEEN = "The server did not answer, and this clip is not in your library read just now, so it was probably not saved: pressing Save clip again anyway sends it once more.";
const UNREAD = "The server did not answer, so the clip may have been saved, and your library could not be read again. Check in a moment: saving it again would make two clips if the first one went.";

describe("RemoteCallPanel: a clip save with no answer", () => {
  // Supervisor round 39, broken 2: a clip the library read did not list could only be saved again with other marks or title.
  it("not found in the library: offers Save clip again anyway, which sends the same clip once, keeping the clip, title and note", async () => {
    const adds = serve(() => Promise.reject(new TypeError("Failed to fetch")), []);
    await markAndSave("Price objection");
    const line = await screen.findByText(NOT_SEEN);
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect((screen.getByLabelText("Clip title") as HTMLInputElement).value).toBe("Price objection");
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("Good close");
    expect(adds).toHaveLength(1);
    const again = screen.getByRole("button", { name: "Save clip again anyway to Mine" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(adds).toHaveLength(2));
    expect(adds[1]).toEqual(adds[0]);
    await screen.findByText(NOT_SEEN);
    expect(adds).toHaveLength(2);
  });

  it("a gateway page with no sentence and an unreadable library: Save clip waits, claims no read, and Try again settles it", async () => {
    serve(() => Promise.resolve(new Response("<html>Gateway timeout</html>", { status: 504 })), "fail");
    await markAndSave("Price objection");
    const line = await screen.findByText(UNREAD);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect((screen.getByRole("button", { name: "Save clip to Mine" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save clip to Mine" }) as HTMLButtonElement).disabled).toBe(true);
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
    expect((await screen.findByText(NOT_SEEN)).getAttribute("role")).toBe("status");
  });

  it("a refusal in the route's words is said as it is", async () => {
    serve(() => json({ error: "Couldn't save the clip." }, 500), []);
    await markAndSave("Price objection");
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain("Couldn't save the clip.");
    expect(line.textContent).not.toContain("may have been saved");
  });
});
