// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AddContact } from "../DealAccountContacts";

/**
 * Round 30 sweep: making a contact whose answer was lost said "Couldn't add the contact." with the name still typed, so
 * New contact again made a second one. Now it searches again with the name kept, so a contact that was made shows to
 * pick, and the line says to pick it rather than make it again. A cut-off answer that made it says the same.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(
  post: () => Promise<Response>,
  madeShowsAfter: boolean,
  opts: { namesake?: boolean; searchFailsAfter?: boolean } = {},
) {
  const seen = { posts: 0, searches: 0, nameSearches: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    seen.searches += 1;
    if (String(url).includes("q=Lee")) seen.nameSearches += 1;
    if (opts.searchFailsAfter && seen.posts > 0) return new Response("{}", { status: 500 });
    const made = madeShowsAfter && seen.posts > 0;
    const list = [
      ...(opts.namesake ? [{ id: "c1", name: "Lee Park", title: "Buyer" }] : []),
      ...(made ? [{ id: "c7", name: "Lee Park", title: null }] : []),
    ];
    return new Response(JSON.stringify({ contacts: list }));
  }));
  return seen;
}

const status = () => screen.getAllByRole("status").map((n) => n.textContent ?? "").join(" | ");

async function make(seen: { nameSearches: number }) {
  const onError = vi.fn();
  const onPicked = vi.fn();
  render(<AddContact accountId="a1" onPicked={onPicked} onError={onError} onCancel={() => {}} />);
  fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Lee Park" } });
  // The name's own search has run (and found nothing) before New contact is pressed.
  await vi.waitFor(() => expect(seen.nameSearches).toBe(1));
  fireEvent.click(await screen.findByRole("button", { name: /New contact “Lee Park”/ }));
  return { onError, onPicked };
}

describe("AddContact: a new contact with no clear answer", () => {
  it("no answer searches again, shows the made contact to pick, and says to pick it", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), true);
    const { onError, onPicked } = await make(seen);
    expect(await screen.findByRole("button", { name: /Lee Park — / })).toBeTruthy();
    await vi.waitFor(() => expect(status()).toMatch(/a contact with this name now shows above, so it was probably made\. Pick it/));
    expect((screen.getByRole("button", { name: /New contact “Lee Park”/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect(onError).not.toHaveBeenCalledWith(expect.stringMatching(/may have been made/));
    expect(onPicked).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Contact name") as HTMLInputElement).value).toBe("Lee Park");
    expect(seen.posts).toBe(1);
  });

  // Round 36 held New contact while the name and title were the ones sent. Round 37 (BROKEN 2): once the search read
  // again shows no such contact, "New contact again anyway" makes it on purpose; a change still frees it.
  it("no answer and no such contact read again: New contact again anyway makes it; a change frees it", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), false);
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/no contact with this name shows above, so it was probably not made\. Press New contact again anyway/));
    const btn = screen.getByRole("button", { name: "New contact “Lee Park” on this account again anyway" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "CFO" } });
    expect(screen.getByRole("button", { name: "New contact “Lee Park” on this account" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /again anyway/ }));
    await vi.waitFor(() => expect(seen.posts).toBe(2));
  });

  it("while the search reads again, New contact waits", async () => {
    let finish: (r: Response) => void = () => {};
    const seen = { posts: 0, nameSearches: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
      if (String(url).includes("q=Lee")) seen.nameSearches += 1;
      if (seen.posts > 0) return new Promise<Response>((r) => (finish = r));
      return new Response(JSON.stringify({ contacts: [] }));
    }));
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/Looking for it in the list again/));
    const btn = screen.getByRole("button", { name: /New contact “Lee Park”/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(seen.posts).toBe(1);
    await vi.waitFor(() => expect(seen.nameSearches).toBe(2));
    finish(new Response(JSON.stringify({ contacts: [] })));
    expect(await screen.findByRole("button", { name: /again anyway/ })).toBeTruthy();
  });

  // Only a new row counts as landed: a namesake already shown before the press is not this contact being made.
  it("a namesake already shown before the press is not taken as made", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), false, { namesake: true });
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/probably not made/));
    expect(screen.getByRole("button", { name: /again anyway/ })).toBeTruthy();
  });

  // Cross-exam round 39, D6: a failed re-read used to offer again anyway; now New contact waits and Try again reads in place.
  it("a search that fails when read again keeps New contact waiting, with Try again", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), false, { searchFailsAfter: true });
    await make(seen);
    expect(await screen.findByText(/the contacts could not be read again\. New contact waits, because pressing it again would make a second one if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect((screen.getByRole("button", { name: /New contact “Lee Park”/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
  });

  // BROKEN 1: the reason is its own line, so the error line being cleared by another press does not take it away.
  it("the reason stays after a pick clears the error line", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), true);
    const { onError, onPicked } = await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/probably made/));
    onError.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Lee Park — / }));
    await vi.waitFor(() => expect(onPicked).toHaveBeenCalledWith("c7", "other"));
    expect(onError).toHaveBeenCalledWith(null);
    expect(status()).toMatch(/probably made/);
  });

  it("a success keeps a name typed while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    const seen = serve(() => new Promise<Response>((r) => (answer = r)), false);
    const { onPicked } = await make(seen);
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Lee Parker" } });
    answer(new Response(JSON.stringify({ id: "c8" }), { status: 201 }));
    await vi.waitFor(() => expect(onPicked).toHaveBeenCalledWith("c8", "other"));
    expect((screen.getByLabelText("Contact name") as HTMLInputElement).value).toBe("Lee Parker");
  });

  it("a gateway page is read the same way", async () => {
    const seen = serve(() => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 504 })), false);
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/probably not made/));
  });

  it("a made contact whose answer was cut off says it was made and to pick it", async () => {
    const seen = serve(() => Promise.resolve(new Response("{", { status: 201 })), true);
    const { onPicked } = await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/The contact was made, but the answer was cut off/));
    expect((screen.getByRole("button", { name: /New contact “Lee Park”/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect(onPicked).not.toHaveBeenCalled();
  });

  it("a refusal shows the route's sentence", async () => {
    const seen = serve(() => Promise.resolve(new Response(JSON.stringify({ error: "A contact needs a name." }), { status: 400 })), false);
    const { onError } = await make(seen);
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith("A contact needs a name."));
  });
});
