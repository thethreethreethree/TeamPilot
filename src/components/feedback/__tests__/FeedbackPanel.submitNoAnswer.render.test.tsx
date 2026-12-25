// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 27 sweep. A feedback report that met a gateway page said "Couldn't submit" over "HTTP 504", and the
 * form invited a second send, though the report may already be on the record. No answer said "Network error". Both now
 * say it may have been received and point to My feedback; what was written stays.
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
function serve(answer: () => Promise<Response>) {
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url === "/api/feedback" && init?.method === "POST") { seen.posts += 1; return answer(); }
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
const UNSURE = ["Not sure it went through", "Your feedback may have been received. Check My feedback before sending it again."];

describe("Feedback: a report with no clear answer", () => {
  it("a gateway page says it may have been received, never a status code, and keeps what was written", async () => {
    serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    const title = await submit();
    await waitFor(() => expect(toasts.error).toContainEqual(UNSURE));
    expect(toasts.error.flat().join(" ")).not.toMatch(/HTTP|504/);
    expect(title.value).toBe(TITLE);
    expect(toasts.success).toEqual([]);
  });

  it("no answer says the same", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await submit();
    await waitFor(() => expect(toasts.error).toContainEqual(UNSURE));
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

  it("after no clear answer Submit stays off with a note until the title changes, then sends again", async () => {
    const seen = serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    const title = await submit();
    await waitFor(() => expect(toasts.error).toContainEqual(UNSURE));
    const button = screen.getByRole("button", { name: /^Submit$/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/may have been received already\. Check My feedback, then change the title or the words/);
    fireEvent.click(button);
    expect(seen.posts).toBe(1);
    fireEvent.change(title, { target: { value: `${TITLE} on the AP page` } });
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/may have been received already/)).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(seen.posts).toBe(2));
  });
});
