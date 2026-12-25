// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ElementResourceManager } from "../ElementResources";
import { RUBRIC_ELEMENTS, type Resource } from "@/lib/coach/remote/elementResources";

/**
 * Attaching a learning resource adds a new one each time, so a second Attach after an answer that never came attached
 * the same link twice. The list is now read again: a fresh copy clears the form; otherwise it says the link may have
 * been attached and Attach waits until the title or link changes. A failed re-read keeps the form (round 31).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EL = RUBRIC_ELEMENTS.remote[0]!.id;
const res = (key: string, title: string, url: string): Resource => ({ key, rubric: "remote", elementId: EL, title, url, createdAt: "2026-12-25T00:00:00Z" });

type Post = "throw" | "gateway";
function serve(post: Post, reads: Array<Resource[] | "fail">) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      if (post === "throw") throw new TypeError("Failed to fetch");
      return new Response("<html>Bad gateway</html>", { status: 502 });
    }
    const r = reads[Math.min(st.reads++, reads.length - 1)]!;
    if (r === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ available: true, canEdit: true, resources: r }));
  }));
  return st;
}

async function attach(title: string, url: string) {
  render(<ElementResourceManager />);
  const t = (await screen.findByPlaceholderText(/Title, e\.g\./)) as HTMLInputElement;
  const u = screen.getByPlaceholderText(/https:/) as HTMLInputElement;
  fireEvent.change(t, { target: { value: title } });
  fireEvent.change(u, { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: /Attach/ }));
  return { t, u };
}

describe("ElementResourceManager: an attach with no answer", () => {
  it("the list read again shows a fresh copy: it went in and the form clears", async () => {
    serve("throw", [[], [res("k1", "Price talk", "https://x.test/a")]]);
    const { t, u } = await attach("Price talk", "https://x.test/a");
    await waitFor(() => expect(t.value).toBe(""));
    expect(u.value).toBe("");
    expect(screen.queryByText(/may have been attached/)).toBeNull();
  });

  // Sweep 2026-12-25: a read that worked and shows no fresh copy offers Attach again anyway, the same words.
  it.each<Post>(["throw", "gateway"])("%s and no fresh copy: says it was probably not attached, keeps the form, offers Attach again anyway", async (kind) => {
    const st = serve(kind, [[res("k0", "Price talk", "https://x.test/a")], [res("k0", "Price talk", "https://x.test/a")]]);
    const { t } = await attach("Price talk", "https://x.test/a");
    expect((await screen.findByText(/does not show this resource, so it was probably not attached\. Press Attach again anyway/)).closest("[role=alert]")).toBeTruthy();
    expect(t.value).toBe("Price talk");
    const btn = screen.getByRole("button", { name: /Attach again anyway/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.submit(btn.closest("form")!);
    await waitFor(() => expect(st.posts).toBe(2));
  });

  it("a failed re-read keeps the list and the form on screen", async () => {
    serve("throw", [[], "fail"]);
    const { t } = await attach("Price talk", "https://x.test/a");
    expect(await screen.findByText(/and the list could not be read again/)).toBeTruthy();
    expect(t.value).toBe("Price talk");
    expect(screen.queryByText(/Couldn.t load the learning resources/)).toBeNull();
  });

  it("a remove with no answer says it may have been removed and reads the list again", async () => {
    const st = serve("throw", [[res("k0", "Price talk", "https://x.test/a")], []]);
    render(<ElementResourceManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Price talk" }));
    expect((await screen.findByText("The server did not answer, but it was removed.")).closest("[role=status]")).toBeTruthy();
    expect(st.reads).toBe(2);
  });
});
