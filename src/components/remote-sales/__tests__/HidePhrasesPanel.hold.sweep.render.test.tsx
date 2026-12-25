// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/**
 * Sweep 2026-12-25: Add phrase did not hold after a lost answer, and hide_phrases has no unique key, so a second press
 * added the phrase twice. Now the phrase sent is held until it changes; a list read again settles it; "Add it again
 * anyway" is offered only when that read worked and did not show it; a failed read offers Try again, keeping the box.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };
const P2 = { id: "p2", phrase: "Doctor  Appointment", hiding: 0 };

function serve(opts: { list: (n: number) => Response | Promise<Response>; post?: () => Promise<Response> }) {
  const seen = { posts: [] as unknown[], reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      seen.posts.push(JSON.parse(String(init.body)));
      return opts.post ? opts.post() : Promise.reject(new TypeError("Failed to fetch"));
    }
    seen.reads += 1;
    return opts.list(seen.reads);
  }));
  return seen;
}
const ok = (phrases: unknown[]) => new Response(JSON.stringify({ phrases, hiddenCalls: [] }));
const box = () => screen.getByLabelText("Phrase") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: "Add phrase" }) as HTMLButtonElement;

describe("HidePhrasesPanel: an add with no answer (sweep 2026-12-25)", () => {
  it("a list read again that does not show it holds Add phrase until the phrase changes, and offers Add it again anyway", async () => {
    const seen = serve({ list: () => ok([P1]) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(/The list above was read again and does not show it\. Add it again anyway: if it was saved, it is not added twice\./)).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
    fireEvent.click(addBtn());
    expect(seen.posts).toHaveLength(1);
    expect(box().value).toBe("doctor appointment");
    // The deliberate second press sends the same phrase once more.
    fireEvent.click(screen.getByRole("button", { name: "Add it again anyway" }));
    await waitFor(() => expect(seen.posts).toHaveLength(2));
    expect(seen.posts[1]).toEqual({ phrase: "doctor appointment" });
  });

  it("the held line goes once the phrase changes", async () => {
    serve({ list: () => ok([P1]) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await screen.findByText(/may have been saved\. The list above was read again/);
    fireEvent.change(box(), { target: { value: "doctor appointments" } });
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add it again anyway" })).toBeNull();
    expect(addBtn().disabled).toBe(false);
  });

  it("a failed re-read says so, offers no Add again anyway, and Try again settles it from the list, keeping a changed box", async () => {
    const seen = serve({ list: (n) => (n === 1 ? ok([P1]) : n === 2 ? new Response("{}", { status: 503 }) : ok([P1, P2])) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(/and the list could not be read again\. Try again to read it before adding the phrase again\./)).toBeTruthy();
    expect(screen.queryByText(/read again and does not show/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add it again anyway" })).toBeNull();
    expect(addBtn().disabled).toBe(true);
    // Try again is the third read; it shows the phrase (spelled differently), so the add is settled and the box clears.
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Try again" }).at(-1)!); });
    expect(await screen.findByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    expect(seen.reads).toBe(3);
    expect(box().value).toBe("");
    expect(seen.posts).toHaveLength(1);
  });

  it("words typed while the add was out stay when the list read again shows the phrase sent", async () => {
    let answer: () => void = () => {};
    serve({
      list: (n) => ok(n === 1 ? [P1] : [P1, P2]),
      post: () => new Promise<Response>((_r, reject) => { answer = () => reject(new TypeError("Failed to fetch")); }),
    });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    fireEvent.change(box(), { target: { value: "school pickup" } });
    await act(async () => { answer(); });
    expect(await screen.findByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    expect(box().value).toBe("school pickup");
  });

  it("an add the route answers with the phrase it already has says so", async () => {
    serve({ list: () => ok([P1]), post: async () => new Response(JSON.stringify({ ok: true, phraseId: "p1", existing: true, checking: 0 })) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "Personal call" } });
    fireEvent.click(addBtn());
    expect(await screen.findByText('"Personal call" is already on the list above.')).toBeTruthy();
    expect(box().value).toBe("");
  });
});
