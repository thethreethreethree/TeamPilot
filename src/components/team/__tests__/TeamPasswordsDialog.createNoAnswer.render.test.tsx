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
  // Supervisor round 37: Create used to wait until the title or password changed, so the same true one could never be made.
  it("not in the list read again: Create turns into a deliberate Create again anyway with its reason; a change brings back Create", async () => {
    const st = serve("drop", []);
    await create();
    const line = await screen.findByText("The server did not answer, and this team password is not in the list read again, so it was probably not created. Press Create again anyway to create it.");
    expect(line.getAttribute("role")).toBe("status");
    expect(st.reads).toBe(2);
    expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create again anyway" }));
    await waitFor(() => expect(st.posts).toBe(2));
    await screen.findByRole("button", { name: "Create again anyway" });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team 2" } });
    expect(createBtn().disabled).toBe(false);
    expect(screen.queryByText(/not in the list read again/)).toBeNull();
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

  // Cross-exam round 37: nothing failed when the password box was cleared even though it had changed while saving.
  it("a success keeps a password typed while it saved, and clears the title that was sent", async () => {
    let answer: (r: Response) => void = () => {};
    serve(() => new Promise<Response>((r) => (answer = r)), [MADE]);
    await create();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Yy8!another-pass-long" } });
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(""));
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("Yy8!another-pass-long");
  });

  // Supervisor round 37, broken 1: the reason for the hold lived in the shared error line, which a delete cleared.
  it("the hold's reason stays after a delete clears the error line", async () => {
    const OLD = { id: "p1", title: "Day team", secret: "Xx7!old-pass-long-one", created_at: "2026-12-20" };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ passwords: [OLD] }));
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText("Day team");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: SECRET } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByText(/not in the list read again/);
    fireEvent.click(screen.getByRole("button", { name: "Delete Day team" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Day team")).toBeNull());
    expect(screen.getByText(/not in the list read again/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create again anyway" })).toBeTruthy();
  });

  // Cross-exam round 37, D8: a re-read that a newer read took over said "the list could not be read again".
  it("a re-read taken over by a newer read uses the newer read's answer", async () => {
    const OLD = { id: "p1", title: "Day team", secret: "Xx7!old-pass-long-one", created_at: "2026-12-20" };
    let posted = false;
    let readsAfter = 0;
    let releaseFirst: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posted = true;
        throw new TypeError("Failed to fetch");
      }
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
      if (posted && readsAfter++ === 0) await new Promise<void>((r) => { releaseFirst = r; });
      return new Response(JSON.stringify({ passwords: [OLD] }));
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText("Day team");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: SECRET } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(readsAfter).toBe(1));
    // A delete reads the list again while the re-read is out: that newer read takes over.
    fireEvent.click(screen.getByRole("button", { name: "Delete Day team" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(readsAfter).toBe(2));
    releaseFirst();
    expect(await screen.findByText(/not in the list read again/)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
