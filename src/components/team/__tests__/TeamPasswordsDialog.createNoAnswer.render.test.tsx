// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";

/**
 * Round 36: creating a team password with no answer said it may have gone through and left Create live with the same
 * title and password, so one more press made it twice. The list is read again: one more with this title and password
 * means it was made, and the boxes clear; otherwise Create waits until the title or password changes.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const SECRET = "Zz9!synthetic-pass-long";
const MADE = { id: "p2", title: "Night team", secret: SECRET, created_at: "2026-12-25" };

function serve(post: "drop" | (() => Promise<Response>), after: unknown[]) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      if (post === "drop") throw new TypeError("Failed to fetch");
      return post();
    }
    st.reads += 1;
    return new Response(JSON.stringify({ passwords: st.posts > 0 ? after : [] }));
  }));
  return st;
}
async function create() {
  render(<TeamPasswordsDialog open onClose={() => {}} />);
  await screen.findByText(/No team passwords yet/);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: SECRET } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
}
const createBtn = () => screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;

describe("TeamPasswordsDialog: create with no answer", () => {
  it("holds Create while the title and password are the ones sent; a change frees it", async () => {
    const st = serve("drop", []);
    await create();
    expect(await screen.findByText("The server did not answer, so this team password may have been created. Check the list below, then change the title or password to create it again.")).toBeTruthy();
    expect(st.reads).toBe(2);
    expect(createBtn().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team 2" } });
    expect(createBtn().disabled).toBe(false);
  });

  it("a re-read that shows it means it was made: the boxes clear", async () => {
    serve("drop", [MADE]);
    await create();
    expect(await screen.findByText("Night team")).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been created/)).toBeNull();
  });

  it("a success keeps a title typed while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    serve(() => new Promise<Response>((r) => (answer = r)), [MADE]);
    await create();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekend team" } });
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Weekend team");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });
});
