// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AddContact } from "../DealAccountContacts";

/**
 * Cross-exam round 39 on making a contact with no answer.
 *  · D3: the search answers up to 50 matches and the screen keeps 8. A made "Lee" sorting ninth was judged absent and
 *    New contact again anyway made a second one.
 *  · D6: a failed re-read offered again anyway; now Try again reads in place, and again anyway comes only after a read
 *    that worked shows nothing.
 *  · Unclear: the search had failed before the press, so a namesake shown now may be this press or an earlier one.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type List = Array<{ id: string; name: string; title: string | null }>;
/** Search answers in order after the press ("fail" or a list); before the press, `pre`. */
function serve(pre: List | "fail", after: Array<List | "fail">) {
  const seen = { posts: 0, nameSearches: 0, afterReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
    if (String(url).includes("q=Lee")) seen.nameSearches += 1;
    const l = seen.posts === 0 ? pre : after[Math.min(seen.afterReads++, after.length - 1)]!;
    if (l === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ contacts: l }));
  }));
  return seen;
}
const others = (n: number): List => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, name: `Aalee ${String(i).padStart(2, "0")}`, title: null }));
const status = () => screen.getAllByRole("status").map((n) => n.textContent ?? "").join(" | ");

async function make(seen: { nameSearches: number }) {
  render(<AddContact accountId="a1" onPicked={vi.fn()} onError={vi.fn()} onCancel={() => {}} />);
  fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Lee" } });
  await vi.waitFor(() => expect(seen.nameSearches).toBe(1));
  fireEvent.click(await screen.findByRole("button", { name: /New contact “Lee”/ }));
}

describe("AddContact, cross-exam round 39", () => {
  it("D3: a made contact sorting ninth is found, shown to pick, and New contact is not offered again", async () => {
    const seen = serve(others(8), [[...others(8), { id: "c9", name: "Lee", title: null }]]);
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/a contact with this name now shows above, so it was probably made/));
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Lee — Add to deal/ })).toBeTruthy();
  });

  it("D3: a full answer of 50 with no match does not say probably not made", async () => {
    const seen = serve(others(50), [others(50)]);
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/more contacts match this name than the list can show/));
    expect(screen.queryByText(/probably not made/)).toBeNull();
  });

  it("D6: Try again after a failed re-read reads in place and then offers again anyway when nothing shows", async () => {
    const seen = serve([], ["fail", []]);
    await make(seen);
    await screen.findByText(/New contact waits, because pressing it again would make a second one if it went/);
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(status()).toMatch(/probably not made/));
    expect((screen.getByRole("button", { name: /New contact “Lee” on this account again anyway/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(seen.posts).toBe(1);
  });

  it("D6: while the Try again read is out, New contact stays held", async () => {
    let finish: (r: Response) => void = () => {};
    const seen = { posts: 0, nameSearches: 0, afterReads: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
      if (String(url).includes("q=Lee")) seen.nameSearches += 1;
      if (seen.posts === 0) return new Response(JSON.stringify({ contacts: [] }));
      seen.afterReads += 1;
      if (seen.afterReads === 1) return new Response("{}", { status: 500 });
      return new Promise<Response>((r) => (finish = r));
    }));
    await make(seen);
    await screen.findByText(/New contact waits/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(seen.afterReads).toBe(2));
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect((screen.getByRole("button", { name: /New contact “Lee”/ }) as HTMLButtonElement).disabled).toBe(true);
    finish(new Response(JSON.stringify({ contacts: [] })));
    expect(await screen.findByRole("button", { name: /again anyway/ })).toBeTruthy();
  });

  it("unclear: the search failed before the press; a namesake shown now may be an earlier one", async () => {
    const seen = serve("fail", [[{ id: "c1", name: "Lee", title: null }]]);
    await make(seen);
    await vi.waitFor(() => expect(status()).toMatch(/which may be this press or an earlier one\. Pick it if it is the one, or press New contact again anyway: it makes a second one if this press went\./));
    expect(screen.getByRole("button", { name: /again anyway/ })).toBeTruthy();
  });
});
