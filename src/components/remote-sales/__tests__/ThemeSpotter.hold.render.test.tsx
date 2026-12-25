// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Theme Spotter (sweep 2026-12-25): a follow-up question typed while an analysis starts is kept; a start with no answer
 * that is not in the list read again holds Find themes until the question changes (a second press is a second, billed
 * analysis); one the list shows says it started.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ThemeSpotter } from "../ThemeSpotter";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, analyses: [] as Array<{ id: string; question: string; days: number; calls: number; status: string; createdAt: string }> };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (String(u).includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { question: string; days: number };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.analyses.push({ id: `a${st.posts}`, question: b.question, days: b.days, calls: 3, status: "running", createdAt: "2026-12-25" });
      if (post === "ok") return new Response(JSON.stringify({ id: `a${st.posts}`, calls: 3 }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ available: true, remaining: 10, analyses: st.analyses }));
  }));
  render(<ThemeSpotter />);
  return st;
}
const q = () => screen.getByLabelText("Question") as HTMLInputElement;
const find = () => screen.getByRole("button", { name: /Find themes|Starting/ }) as HTMLButtonElement;

describe("Theme Spotter: what was typed, and a start with no answer", () => {
  it("a follow-up typed while the analysis started is kept", async () => {
    const st = mount("ok");
    await screen.findByText("No analyses yet.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    fireEvent.change(q(), { target: { value: "Who decides on price?" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Reading 3 calls now/);
    expect(q().value).toBe("Who decides on price?");
  });

  it("two presses before the button re-renders start one analysis", async () => {
    const st = mount("ok");
    await screen.findByText("No analyses yet.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    // Both presses land in one batch, before Starting… disables the button: only the latch stops the second.
    const btn = find() as unknown as Record<string, { onClick: () => void }>;
    const press = btn[Object.keys(btn).find((k) => k.startsWith("__reactProps$"))!]!.onClick;
    await act(async () => { press(); press(); });
    await act(async () => { st.release(); });
    expect(st.posts).toBe(1);
  });

  it("no answer and not in the list: Find themes holds until the question changes", async () => {
    const st = mount("drop");
    await screen.findByText("No analyses yet.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/the analysis may have started\. Check the list below, then change the question/)).toBeTruthy();
    expect(find().disabled).toBe(true);
    fireEvent.click(find());
    expect(st.posts).toBe(1);
    fireEvent.change(q(), { target: { value: "Why do they hesitate on price?" } });
    expect(find().disabled).toBe(false);
  });

  it("no answer but the list shows it: it says it started and clears", async () => {
    const st = mount("drop-landed");
    await screen.findByText("No analyses yet.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/The analysis started\. The server was slow to answer/)).toBeTruthy();
    await waitFor(() => expect(q().value).toBe(""));
  });
});
