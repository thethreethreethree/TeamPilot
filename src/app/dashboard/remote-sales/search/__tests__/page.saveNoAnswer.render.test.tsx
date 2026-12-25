// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";

/**
 * Saving a search creates one. With no answer it may have been saved: the list is read again, the name stays, and the
 * line says to check before saving again. A cut-off success reads the list; a refusal keeps the route's words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Rep", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

const NO_ANSWER = "The server did not answer, and this search is not in your saved searches read just now, so it was probably not saved: pressing Save again anyway sends it once more.";
type Answer = "throw" | { status: number; body: unknown };
function serve(save: Answer, after: unknown[] = []) {
  const st = { listReads: 0, posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (u === "/api/coach/remote/saved-searches" && init?.method === "POST") {
      st.posts++;
      if (save === "throw") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(save.body), { status: save.status });
    }
    if (u === "/api/coach/remote/saved-searches") {
      st.listReads++;
      return new Response(JSON.stringify({ available: true, searches: st.posts > 0 ? after : [] }));
    }
    return new Response(JSON.stringify({ rows: [], trackers: [], members: [], categories: [] }));
  }));
  return st;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function pressSave() {
  render(<SearchCallsPage />);
  const name = (await screen.findByLabelText("Saved search name")) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "Price talk" } });
  fireEvent.click(screen.getByRole("button", { name: "Save search" }));
  return name;
}

describe("Search — saving a search with no answer", () => {
  it.each<[string, Answer]>([["a dropped connection", "throw"], ["a gateway page", { status: 504, body: {} }]])("%s: says it may be saved, keeps the name, reads the list again", async (_l, answer) => {
    const st = serve(answer);
    const name = await pressSave();
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(name.value).toBe("Price talk");
    await waitFor(() => expect(st.listReads).toBeGreaterThanOrEqual(2));
  });
  // Round 36: Save stayed live with the same name, so one more press made a second saved search.
  it("no answer holds Save while the name is the one sent; a new name frees it", async () => {
    const st = serve("throw");
    const name = await pressSave();
    await screen.findByText(NO_ANSWER);
    const btn = screen.getByRole("button", { name: "Save search" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(st.posts).toBe(1);
    fireEvent.change(name, { target: { value: "Price talk 2" } });
    expect(btn.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Save again anyway" })).toBeNull();
  });
  // Supervisor round 39, broken 2: a search the list read again did not show could only be saved again under a new name.
  it("a re-read that shows nothing offers Save again anyway, which sends the same search once", async () => {
    const st = serve("throw");
    await pressSave();
    await screen.findByText(NO_ANSWER);
    const again = screen.getByRole("button", { name: "Save again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await new Promise((r) => setTimeout(r, 20));
    expect(st.posts).toBe(2);
  });
  it("a failed re-read keeps Save held, claims no read, and Try again settles it", async () => {
    let listFails = false;
    const st = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u === "/api/coach/remote/saved-searches" && init?.method === "POST") {
        st.posts++;
        listFails = true;
        throw new TypeError("Failed to fetch");
      }
      if (u === "/api/coach/remote/saved-searches") {
        if (listFails) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ available: true, searches: [] }));
      }
      return new Response(JSON.stringify({ rows: [], trackers: [], members: [], categories: [] }));
    }));
    await pressSave();
    const line = await screen.findByText(/your saved searches could not be read again\. Check in a moment: saving it again would make two if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save again anyway" })).toBeNull();
    listFails = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(((await screen.findByRole("button", { name: "Save search" })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });
  it("a re-read that shows the new saved search means it was saved: the name clears", async () => {
    // The page's own default filters, as it sends them.
    serve("throw", [{ id: "s9", name: "Price talk", query: "grade=missed", following: false, newCount: 0, newCapped: false, mine: true, shared: false, sharedBy: null }]);
    const name = await pressSave();
    await waitFor(() => expect(name.value).toBe(""));
    expect(screen.queryByText(NO_ANSWER)).toBeNull();
  });
  it("a success keeps a name typed while it saved", async () => {
    let release: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u === "/api/coach/remote/saved-searches" && init?.method === "POST") return new Promise<Response>((r) => (release = r));
      if (u === "/api/coach/remote/saved-searches") return new Response(JSON.stringify({ available: true, searches: [] }));
      return new Response(JSON.stringify({ rows: [], trackers: [], members: [], categories: [] }));
    }));
    const name = await pressSave();
    fireEvent.change(name, { target: { value: "Competitor talk" } });
    release(new Response(JSON.stringify({ search: { id: "s1", name: "Price talk", query: "", following: false, newCount: 0, newCapped: false, mine: true, shared: false, sharedBy: null } })));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save search" }) as HTMLButtonElement).disabled).toBe(false));
    expect(name.value).toBe("Competitor talk");
  });
  it("a cut-off success clears the name and reads the list", async () => {
    const st = serve({ status: 200, body: {} });
    const name = await pressSave();
    await waitFor(() => expect(st.listReads).toBeGreaterThanOrEqual(2));
    expect(name.value).toBe("");
    expect(screen.queryByText(NO_ANSWER)).toBeNull();
  });
  it("a refusal keeps the route's words and the name", async () => {
    serve({ status: 400, body: { error: "You already have a saved search with that name." } });
    const name = await pressSave();
    expect(await screen.findByText("You already have a saved search with that name.")).toBeTruthy();
    expect(name.value).toBe("Price talk");
  });
  it("a second press while the first is on its way sends nothing", async () => {
    let release: () => void = () => {};
    const st = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u === "/api/coach/remote/saved-searches" && init?.method === "POST") {
        st.posts++;
        await new Promise<void>((r) => (release = r));
        return new Response(JSON.stringify({ search: { id: "s1", name: "Price talk", query: "", following: false, newCount: 0, newCapped: false, mine: true, shared: false, sharedBy: null } }));
      }
      if (u === "/api/coach/remote/saved-searches") return new Response(JSON.stringify({ available: true, searches: [] }));
      return new Response(JSON.stringify({ rows: [], trackers: [], members: [], categories: [] }));
    }));
    await pressSave();
    fireEvent.click(screen.getByRole("button", { name: "Save search" }));
    expect(st.posts).toBe(1);
    release();
    await waitFor(() => expect(screen.getByText("Price talk")).toBeTruthy());
  });

  // Supervisor round 37, broken 1: the reason lived in the shared error line, which Search cleared while Save stayed held.
  it("the hold's reason stays after Search clears the error line", async () => {
    serve("throw");
    await pressSave();
    const line = await screen.findByText(NO_ANSWER);
    expect(line.getAttribute("role")).toBe("status");
    fireEvent.click(screen.getAllByRole("button", { name: /^Search$/ })[0]!);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(NO_ANSWER)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save search" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
