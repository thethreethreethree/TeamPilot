// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Share with a colleague (sweep 2026-12-25): a note typed while the share saved is kept when it answers, and a share
 * with no answer that is not in the list read again holds Share, with "Share again anyway" once a read shows it is not
 * there and Try again when the read failed.
 */
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "me" }));
import { ShareWithColleague } from "../ShareWithColleague";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, shares: [] as Array<{ grantId: string; granteeId: string; granteeName: string; note: string; createdAt: string }> };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [{ id: "t1", full_name: "Bea" }, { id: "t2", full_name: "Cal" }] }));
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { granteeId: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.shares.push({ grantId: `g${st.posts}`, granteeId: b.granteeId, granteeName: b.granteeId === "t1" ? "Bea" : "Cal", note: "", createdAt: "2026-12-25T00:00:00Z" });
      if (post === "ok") return new Response(JSON.stringify({ ok: true }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ shares: st.shares }));
  }));
  render(<ShareWithColleague sessionId="s1" repId="r1" />);
  return st;
}
const who = () => screen.getByLabelText("Who") as HTMLSelectElement;
const note = () => screen.getByLabelText("Note (optional)") as HTMLTextAreaElement;
const share = () => screen.getByRole("button", { name: /^Share$/ }) as HTMLButtonElement;
async function openAndPick() {
  fireEvent.click(await screen.findByRole("button", { name: "Share this call" }));
  await screen.findByRole("option", { name: "Bea" });
  fireEvent.change(who(), { target: { value: "t1" } });
  fireEvent.change(note(), { target: { value: "Listen at 4:10" } });
}

describe("Share with a colleague: what was typed, and a share with no answer", () => {
  it("a note changed while the share saved is kept when it answers", async () => {
    const st = mount("ok");
    await openAndPick();
    fireEvent.click(share());
    fireEvent.change(note(), { target: { value: "And at 9:30" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Shared\. They'll see it/);
    expect(note().value).toBe("And at 9:30");
  });

  // Supervisor round 39, broken 2: a share the list read again did not show could only be sent again with other words.
  it("no answer and not in the list: Share again anyway sends the same share once; editing brings back Share", async () => {
    const st = mount("drop");
    await openAndPick();
    fireEvent.click(share());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this share is not in your shares read just now, so it probably did not go through: pressing Share again anyway sends it once more.",
    );
    expect(note().value).toBe("Listen at 4:10");
    fireEvent.change(note(), { target: { value: "Listen at 4:15" } });
    expect(share().disabled).toBe(false);
    fireEvent.change(note(), { target: { value: "Listen at 4:10" } });
    const again = screen.getByRole("button", { name: "Share again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the shares could not be read: Share waits, claims no read, and Try again settles it", async () => {
    const st = mount("drop");
    await openAndPick();
    let listFails = true;
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, init) => {
      if (st.posts > 0 && listFails && !init?.method && !String(u).includes("/api/team")) return new Response("{}", { status: 500 });
      return inner(u as string, init);
    });
    fireEvent.click(share());
    await act(async () => { st.release(); });
    const line = await screen.findByText(/and your shares could not be read again\. Check in a moment: sharing it again would notify them twice if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(share().disabled).toBe(true);
    listFails = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Share again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("no answer but the list shows the share: it says so and clears", async () => {
    const st = mount("drop-landed");
    await openAndPick();
    fireEvent.click(share());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/the share is in your list below/)).toBeTruthy();
    await waitFor(() => expect(note().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
