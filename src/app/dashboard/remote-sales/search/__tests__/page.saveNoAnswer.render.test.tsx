// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Saving a search creates one. With no answer it may have been saved: the list is read again, the name stays, and the
 * line says to check before saving again. A cut-off success reads the list; a refusal keeps the route's words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Rep", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

const NO_ANSWER = "The server did not answer, so the search may have been saved. Check your saved searches, then change the name to save it again.";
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
