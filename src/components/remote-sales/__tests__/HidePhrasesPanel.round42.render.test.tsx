// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within, waitFor } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/**
 * Review round 42: a read that a newer read replaced (SUPERSEDED) says nothing about the list. After an add with no
 * answer it was handled only by luck: taken as a read it crashed or gave a wrong sentence (H7, H8). And an add refused
 * because another add of the phrase holds it (409) now reads the list again, so the person sees whether it is there.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };
const P2 = { id: "p2", phrase: "doctor appointment", hiding: 0 };
const ok = (phrases: unknown[]) => new Response(JSON.stringify({ phrases, hiddenCalls: [] }));
const fail = () => new Response("{}", { status: 503 });
const box = () => screen.getByLabelText("Phrase") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: "Add phrase" }) as HTMLButtonElement;
const HELD_409 = "Another add of this phrase started less than a minute ago and may not have finished, so it was not added a second time. Check the list: if it is not there in a minute, add it again.";

type Read = Response | (() => Promise<Response>);
function serve(reads: Read[], write: (method: string) => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
  const seen = { reads: 0, writes: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") {
      seen.writes += 1;
      return write(init.method);
    }
    const r = reads[Math.min(seen.reads++, reads.length - 1)]!;
    return typeof r === "function" ? r() : r.clone();
  }));
  return seen;
}
function deferred() {
  let release: (r: Response) => void = () => {};
  const p = new Promise<Response>((r) => { release = r; });
  return { read: () => p, release };
}
const panelTryAgain = () => within(screen.getByText(/Couldn.t refresh the hide phrases/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" });

describe("HidePhrasesPanel (review round 42)", () => {
  it("H7: the read after a lost add, replaced by a newer read, holds Add and asks to check the list, with no 'anyway'", async () => {
    const slow = deferred();
    const seen = serve([ok([P1]), fail(), slow.read, ok([P1])], async (method) =>
      method === "DELETE" ? new Response(JSON.stringify({ ok: true })) : Promise.reject(new TypeError("Failed to fetch")),
    );
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    // A Retire whose refresh fails leaves the panel's own Try again on screen.
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    await screen.findByText(/Couldn.t refresh the hide phrases/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await waitFor(() => expect(seen.reads).toBe(3));
    await act(async () => { fireEvent.click(panelTryAgain()); });
    await waitFor(() => expect(seen.reads).toBe(4));
    await act(async () => { slow.release(ok([P1])); });
    expect(await screen.findByText('The server did not answer, so "doctor appointment" may have been saved. Check the list above before adding the phrase again.')).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add it again anyway" })).toBeNull();
    expect(seen.writes).toBe(2);
  });

  it("H8: the held line's Try again, replaced by the panel's Try again that finds the phrase, does not undo it", async () => {
    const slow = deferred();
    const seen = serve([ok([P1]), fail(), slow.read, ok([P1, P2])]);
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    const held = (await screen.findByText(/and the list could not be read again\. Try again to read it before adding/)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(held).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(seen.reads).toBe(3));
    await act(async () => { fireEvent.click(panelTryAgain()); });
    expect(await screen.findByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    await act(async () => { slow.release(ok([P1])); });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    expect(screen.queryByText(/Check the list above before adding/)).toBeNull();
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    expect(addBtn().disabled).toBe(false);
  });

  it("a 409 whose read again shows the phrase says it is on the list and clears the box", async () => {
    const seen = serve([ok([P1]), ok([P1, P2])], async () => new Response(JSON.stringify({ error: HELD_409 }), { status: 409 }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "Doctor appointment" } });
    fireEvent.click(addBtn());
    expect(await screen.findByText('"Doctor appointment" is on the list above.')).toBeTruthy();
    expect(box().value).toBe("");
    expect(seen.reads).toBe(2);
  });

  it("a 409 whose read again does not show the phrase says the route's sentence", async () => {
    serve([ok([P1])], async () => new Response(JSON.stringify({ error: HELD_409 }), { status: 409 }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(HELD_409)).toBeTruthy();
    expect(box().value).toBe("doctor appointment");
  });

  it("a 409 whose read again fails says so, with a Try again that reads and settles it", async () => {
    serve([ok([P1]), fail(), ok([P1, P2])], async () => new Response(JSON.stringify({ error: HELD_409 }), { status: 409 }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    const line = (await screen.findByText(`${HELD_409} The list could not be read again. Try again to read it.`)).closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText('"doctor appointment" is on the list above.')).toBeTruthy();
  });
});
