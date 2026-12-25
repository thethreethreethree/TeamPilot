// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EngageTemplates } from "../EngageTemplates";

/**
 * Round 36: a new template saved with no answer said it may have gone through and left Save live with the same draft,
 * so one more press made it twice. The library is read again: a new one with this name and text closes the editor;
 * otherwise Save waits until the draft changes.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const made = { id: "t9", kind: "snippet", name: "Sign-off", subject: null, body: "Thanks, talk soon", isCompany: false, mine: true, updatedAt: "2026-12-25T00:00:00Z" };
function serve(post: "drop" | (() => Promise<Response>), after: unknown[] = [], first: unknown[] = []) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).includes("/booking-link")) return new Response(JSON.stringify({ url: null }));
    if (init?.method === "POST") {
      st.posts += 1;
      if (post === "drop") throw new TypeError("Failed to fetch");
      return post();
    }
    st.reads += 1;
    return new Response(JSON.stringify({ templates: st.posts > 0 ? after : first }));
  }));
  return st;
}
const saveBtn = () => screen.getAllByRole("button", { name: /^Save$|^Save again anyway$|Saving/ }).at(-1) as HTMLButtonElement;
async function draft() {
  render(<EngageTemplates isManager={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "New snippet" }));
  fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Sign-off" } });
  fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, talk soon" } });
  fireEvent.click(saveBtn());
}

describe("EngageTemplates: a new one saved with no answer", () => {
  it("the list read again does not show it: Save again anyway sends the same draft once more (sweep 2026-12-25)", async () => {
    const st = serve("drop");
    await draft();
    expect((await screen.findByText("The server did not answer, and the list below, read again, does not show this snippet, so it was probably not saved. Press Save again anyway to save it.")).getAttribute("role")).toBe("status");
    expect(st.reads).toBe(2);
    expect(saveBtn().textContent).toBe("Save again anyway");
    expect(saveBtn().disabled).toBe(false);
    expect((screen.getByLabelText("Template text") as HTMLTextAreaElement).value).toBe("Thanks, talk soon");
    const bodies = () => (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls.filter(([, i]) => i?.method === "POST").map(([, i]) => i!.body);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(bodies()[1]).toBe(bodies()[0]);
  });

  it("a change to the draft is a fresh save: the button reads Save", async () => {
    serve("drop");
    await draft();
    await screen.findByText("The server did not answer, and the list below, read again, does not show this snippet, so it was probably not saved. Press Save again anyway to save it.");
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, talk soon!" } });
    expect(saveBtn().textContent).toBe("Save");
    expect(screen.queryByText(/probably not saved/)).toBeNull();
  });

  // Only new rows count as landed: one with the same name and text that was already there is not this save.
  it("an older one with the same name and text already in the list is not taken as saved", async () => {
    const old = { ...made, id: "t1" };
    serve("drop", [old], [old]);
    await draft();
    expect(await screen.findByText(/does not show this snippet, so it was probably not saved/)).toBeTruthy();
    expect(screen.queryByText(/Saved\. The answer was lost/)).toBeNull();
    expect(screen.getByLabelText("Template text")).toBeTruthy();
    expect(saveBtn().textContent).toBe("Save again anyway");
  });

  // BROKEN 1: the reason is its own line, so Remove clearing the error line does not take it away.
  it("the reason stays after Remove clears the error line", async () => {
    const other = { ...made, id: "t2", name: "Intro", body: "Hello" };
    let n = 0;
    const st = serve(() => (++n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response(JSON.stringify({ ok: true })))), [other], [other]);
    await draft();
    const reason = await screen.findByRole("status");
    expect(reason.textContent).toMatch(/probably not saved/);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(st.posts).toBe(2));
    await waitFor(() => expect(saveBtn().textContent).toBe("Save again anyway"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/probably not saved/);
  });

  it("a re-read that shows it means it was saved: the editor closes", async () => {
    serve("drop", [made]);
    await draft();
    expect(await screen.findByText("Saved. The answer was lost on the way back, but the snippet is in the list.")).toBeTruthy();
    expect(screen.queryByLabelText("Template text")).toBeNull();
  });

  it("a success keeps the editor open when the draft changed while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    serve(() => new Promise<Response>((r) => (answer = r)), [made]);
    await draft();
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, and talk soon" } });
    answer(new Response(JSON.stringify({ ok: true, id: "t9" })));
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    expect((screen.getByLabelText("Template text") as HTMLTextAreaElement).value).toBe("Thanks, and talk soon");
  });
});
