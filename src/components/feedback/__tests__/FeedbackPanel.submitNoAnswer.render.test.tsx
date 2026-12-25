// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 27 sweep. A feedback report that met a gateway page said "Couldn't submit" over "HTTP 504", and the
 * form invited a second send, though the report may already be on the record. No answer said "Network error". Both now
 * read the person's own feedback again and say what it shows; what was written stays (sweep 2026-12-25: the only way
 * out of a held report was to change the title or the words).
 */
const toasts = vi.hoisted(() => ({ success: [] as string[][], error: [] as string[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: string[]) => toasts.success.push(a), error: (...a: string[]) => toasts.error.push(a), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => ({ enabled: false }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/observe", () => ({ observePatterns: vi.fn() }));
vi.mock("../FeedbackScreenshotEditor", () => ({ FeedbackScreenshotEditor: () => null }));
import { FeedbackPanel } from "../FeedbackPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.success.length = 0;
  toasts.error.length = 0;
});

const TITLE = "The export button does nothing";
type Fb = { kind: string; title: string; body: string; created_at: string };
/** `mine[i]`: what the i-th read of My feedback returns, or "fail". Reads past the list repeat the last entry. */
function serve(answer: () => Promise<Response>, mine: Array<Fb[] | "fail"> = [[]]) {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url === "/api/feedback" && init?.method === "POST") { seen.posts += 1; return answer(); }
    if (url === "/api/feedback?mine=1") {
      const m = mine[Math.min(seen.reads, mine.length - 1)];
      seen.reads += 1;
      if (m === "fail") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ feedback: m }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }));
  return seen;
}
async function submit() {
  render(<FeedbackPanel onClose={() => {}} />);
  const title = screen.getByLabelText("One sentence — what happened or what you noticed") as HTMLInputElement;
  fireEvent.change(title, { target: { value: TITLE } });
  fireEvent.click(screen.getByRole("button", { name: /^Submit$/ }));
  return title;
}
const ABSENT =
  "The server did not answer, and your feedback read again does not show this report, so it probably was not received. Press Submit again anyway to send it.";
const FAILED =
  "The server did not answer, so this may have been received, and your feedback could not be read again. Submit waits until Try again reads it, so it is not filed twice.";

describe("Feedback: a report with no clear answer", () => {
  it("a gateway page reads My feedback again, never shows a status code, and keeps what was written", async () => {
    const seen = serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    const title = await submit();
    expect((await screen.findByText(ABSENT)).getAttribute("role")).toBe("alert");
    expect(seen.reads).toBe(1);
    expect(document.body.textContent).not.toMatch(/HTTP|504/);
    expect(title.value).toBe(TITLE);
    expect(toasts.success).toEqual([]);
  });

  it("no answer reads the same", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await submit();
    expect(await screen.findByText(ABSENT)).toBeTruthy();
  });

  it("a refusal with a sentence shows it", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Title is required." }), { status: 400 }));
    await submit();
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't submit", "Title is required."]));
  });

  it("a refusal with no sentence says try again, not a status code", async () => {
    serve(async () => new Response("<html>Too many</html>", { status: 429 }));
    await submit();
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't submit", "Try again."]));
  });

  it("a received report says so", async () => {
    serve(async () => new Response(JSON.stringify({ id: "f1" }), { status: 201 }));
    await submit();
    await waitFor(() => expect(toasts.success.length).toBe(1));
    expect(toasts.success[0]![0]).toBe("Feedback received");
  });

  it("a read that shows nothing offers Submit again anyway, which sends the same report", async () => {
    const seen = serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    const title = await submit();
    await screen.findByText(ABSENT);
    fireEvent.click(screen.getByRole("button", { name: /^Submit again anyway$/ }));
    await waitFor(() => expect(seen.posts).toBe(2));
    expect(title.value).toBe(TITLE);
  });

  it("a report made since the press is this one: it says received", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, [[{ kind: "bug", title: TITLE, body: "", created_at: new Date(Date.now() + 1000).toISOString() }]]);
    await submit();
    await waitFor(() => expect(toasts.success.length).toBe(1));
    expect(screen.queryByText(ABSENT)).toBeNull();
  });

  it("an earlier report with the same title is not this one; one whose time cannot be read may be either", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, [[{ kind: "bug", title: TITLE, body: "", created_at: "2026-01-01T00:00:00Z" }]]);
    await submit();
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    cleanup();
    serve(async () => { throw new TypeError("Failed to fetch"); }, [[{ kind: "bug", title: TITLE, body: "", created_at: "not a time" }]]);
    await submit();
    expect(await screen.findByText(/it may be an earlier one/)).toBeTruthy();
  });

  it("a failed read holds Submit; Try again only reads, says a second failure, and settles once a read works", async () => {
    const seen = serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }), ["fail", "fail", []]);
    const title = await submit();
    expect(await screen.findByText(FAILED)).toBeTruthy();
    const button = screen.getByRole("button", { name: /^Submit$/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(seen.posts).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FAILED + " It still did not load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect(seen.posts).toBe(1);
    expect(title.value).toBe(TITLE);
  });
});
