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

function serve(post: () => Promise<Response>, madeShowsAfter: boolean) {
  const seen = { posts: 0, searches: 0, nameSearches: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    seen.searches += 1;
    if (String(url).includes("q=Lee")) seen.nameSearches += 1;
    const made = madeShowsAfter && seen.posts > 0;
    return new Response(JSON.stringify({ contacts: made ? [{ id: "c7", name: "Lee Park", title: null }] : [] }));
  }));
  return seen;
}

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
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/may have been made\. If it shows in the list above, pick it/)));
    expect(onPicked).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Contact name") as HTMLInputElement).value).toBe("Lee Park");
    expect(seen.posts).toBe(1);
  });

  it("a gateway page is read the same way", async () => {
    const seen = serve(() => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 504 })), false);
    const { onError } = await make(seen);
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/may have been made/)));
  });

  it("a made contact whose answer was cut off says it was made and to pick it", async () => {
    const seen = serve(() => Promise.resolve(new Response("{", { status: 201 })), true);
    const { onError, onPicked } = await make(seen);
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/The contact was made, but the answer was cut off/)));
    expect(onPicked).not.toHaveBeenCalled();
  });

  it("a refusal shows the route's sentence", async () => {
    const seen = serve(() => Promise.resolve(new Response(JSON.stringify({ error: "A contact needs a name." }), { status: 400 })), false);
    const { onError } = await make(seen);
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith("A contact needs a name."));
  });
});
