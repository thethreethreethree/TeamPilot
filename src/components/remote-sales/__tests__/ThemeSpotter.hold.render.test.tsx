// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Theme Spotter (sweep 2026-12-25): a follow-up question typed while an analysis starts is kept; a start with no answer
 * that is not in the list read again holds Find themes (a second press is a second, billed analysis) and offers "Find
 * themes again anyway" once a read shows it is not there; one the list shows says it started.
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

  // Cross-exam round 39, D1: with the list never loaded, an older analysis of the same question was taken for this one.
  it("list never loaded, no answer, and the read shows an older analysis of this question: not called started", async () => {
    let firstListRead = true;
    const st = mount("drop");
    st.analyses.push({ id: "old", question: "Why do they hesitate?", days: 90, calls: 3, status: "done", createdAt: "2026-11-01" });
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, init) => {
      if (firstListRead && !init?.method && String(u).includes("/themes")) { firstListRead = false; return new Response("{}", { status: 500 }); }
      return inner(u as string, init);
    });
    cleanup();
    render(<ThemeSpotter />);
    await screen.findByText("Couldn't load Theme Spotter.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByText(/shows an analysis of this question/)).textContent).toBe(
      "The server did not answer, and the list read just now shows an analysis of this question, but the list from before could not be read, so it may be an earlier one: check it below, and pressing Find themes again anyway starts and bills another.",
    );
    expect(screen.queryByText(/The analysis started/)).toBeNull();
    expect(q().value).toBe("Why do they hesitate?");
    expect((screen.getByRole("button", { name: "Find themes again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Supervisor round 39, broken 2: an analysis the list read again did not show could only be asked again in other words.
  it("no answer and not in the list: Find themes again anyway sends the same question once; editing brings back Find themes", async () => {
    const st = mount("drop");
    await screen.findByText("No analyses yet.");
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    await act(async () => { st.release(); });
    expect((await screen.findByText(/this analysis is not in the list read just now/)).textContent).toBe(
      "The server did not answer, and this analysis is not in the list read just now, so it probably did not start: pressing Find themes again anyway sends it once more.",
    );
    fireEvent.change(q(), { target: { value: "Why do they hesitate on price?" } });
    expect(screen.getByRole("button", { name: "Find themes" })).toBeTruthy();
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    const again = screen.getByRole("button", { name: "Find themes again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: Find themes waits, claims no read, and Try again settles it", async () => {
    const st = mount("drop");
    await screen.findByText("No analyses yet.");
    let listFails = true;
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, init) => {
      if (st.posts > 0 && listFails && !init?.method && !String(u).includes("/trackers")) return new Response("{}", { status: 500 });
      return inner(u as string, init);
    });
    fireEvent.change(q(), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(find());
    await act(async () => { st.release(); });
    const line = await screen.findByText(/and the list could not be read again\. Check in a moment: starting it again would run and bill it twice if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(find().disabled).toBe(true);
    listFails = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Find themes again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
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
