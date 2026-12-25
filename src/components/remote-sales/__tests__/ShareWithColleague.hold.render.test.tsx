// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Share with a colleague (sweep 2026-12-25): a note typed while the share saved is kept when it answers, and a share
 * with no answer that is not in the list read again holds Share until the teammate or the note changes.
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

  it("no answer and not in the list: Share holds until the teammate or note changes", async () => {
    const st = mount("drop");
    await openAndPick();
    fireEvent.click(share());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/share may have gone through\. Check your shares below/);
    expect(share().disabled).toBe(true);
    fireEvent.click(share());
    expect(st.posts).toBe(1);
    expect(note().value).toBe("Listen at 4:10");
    fireEvent.change(note(), { target: { value: "Listen at 4:15" } });
    expect(share().disabled).toBe(false);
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
