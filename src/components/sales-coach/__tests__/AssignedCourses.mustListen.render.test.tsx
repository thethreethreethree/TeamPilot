// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Must-listen lessons on "Your courses" (RSS Phase 24; 0428): the lesson plays inside the course — no library link, no
 * plain "Mark done"; starting it asks the server; skipping ahead puts the playhead back; speeding up is undone; "Mark
 * done" opens only after it played to the end and the server's time has passed.
 */
import { AssignedCourses } from "../AssignedCourses";

const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const course = (steps: unknown[]) => ({ available: true, assignments: [{ id: "a1", title: "Discovery", summary: null, assignedByName: "Max", dueAt: "2999-01-01T00:00:00Z", done: 0, total: steps.length, state: "not_started", steps }] });
const mustStep = { uid: "m1", title: "Hear the opener", body: "Listen to how she opens.", done: false, kind: "lesson", libraryItemId: "li1", mustWatch: true };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AssignedCourses — must-listen", () => {
  it("shows Start listening instead of the library link and Mark done; after it plays through and the time has passed, Mark done saves", async () => {
    const started = new Date(Date.now() - 120_000).toISOString();
    const fetchMock = vi.fn((u: string, init?: { method?: string }) => {
      if (u.endsWith("/listen")) return ok({ audioUrl: "https://a/x.webm", startMs: 5000, endMs: 65000, needMs: 60000, startedAt: started });
      if (init?.method === "PUT") return ok({ ok: true });
      return ok(course([mustStep]));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<AssignedCourses />);
    fireEvent.click(await screen.findByRole("button", { name: /Discovery/ }));
    expect(screen.queryByText("Listen in the library")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Start listening/ }));
    const done = await screen.findByRole("button", { name: "Mark done" });
    expect(done.hasAttribute("disabled")).toBe(true);
    const audio = container.querySelector("audio")!;
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(5);
    // Speeding up is undone.
    audio.playbackRate = 2;
    fireEvent.rateChange(audio);
    expect(audio.playbackRate).toBe(1);
    // A jump ahead goes back to what was heard.
    audio.currentTime = 50;
    fireEvent.seeking(audio);
    expect(audio.currentTime).toBe(5);
    // Heard normally to the clip's end.
    for (let t = 6; t <= 65; t += 1) {
      audio.currentTime = t;
      fireEvent.timeUpdate(audio);
    }
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark done" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => (i as { method?: string } | undefined)?.method === "PUT")).toBe(true));
  });
  it("a refused start says why and plays nothing", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => (u.endsWith("/listen") ? ok({ error: "This lesson's recording isn't available to you any more. Ask your manager." }, 404) : ok(course([mustStep])))));
    const { container } = render(<AssignedCourses />);
    fireEvent.click(await screen.findByRole("button", { name: /Discovery/ }));
    fireEvent.click(screen.getByRole("button", { name: /Start listening/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't available/);
    expect(container.querySelector("audio")).toBeNull();
  });
  it("an ordinary lesson with a library call keeps its library link and Mark done", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok(course([{ ...mustStep, mustWatch: false }]))));
    render(<AssignedCourses />);
    fireEvent.click(await screen.findByRole("button", { name: /Discovery/ }));
    expect(screen.getByText("Listen in the library")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark done" }).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: /Start listening/ })).toBeNull();
  });
});
