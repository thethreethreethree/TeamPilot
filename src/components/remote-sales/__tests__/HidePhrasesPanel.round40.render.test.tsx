// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/**
 * Sweep 2026-12-25 (review round 40): the panel's own Try again settles a held add once its read works; an older read
 * never puts a retired phrase back; a Retire with no answer whose read failed settles from its own Try again; and two
 * clicks before a re-render send one add.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };
const P2 = { id: "p2", phrase: "Doctor  Appointment", hiding: 0 };
const ok = (phrases: unknown[]) => new Response(JSON.stringify({ phrases, hiddenCalls: [] }));
const fail = () => new Response("{}", { status: 503 });
const box = () => screen.getByLabelText("Phrase") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: "Add phrase" }) as HTMLButtonElement;

function serve(opts: { list: (n: number) => Response | Promise<Response>; write?: (method: string) => Promise<Response> }) {
  const seen = { writes: [] as Array<{ method: string; body: unknown }>, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") {
      seen.writes.push({ method: init.method, body: JSON.parse(String(init.body)) });
      return opts.write ? opts.write(init.method) : Promise.reject(new TypeError("Failed to fetch"));
    }
    seen.reads += 1;
    return opts.list(seen.reads);
  }));
  return seen;
}

describe("HidePhrasesPanel (review round 40)", () => {
  it("the panel's own Try again settles a held add whose read failed: the line says it is on the list and Add is released", async () => {
    const seen = serve({ list: (n) => (n === 1 ? ok([P1]) : n === 2 ? fail() : ok([P1, P2])) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await screen.findByText(/and the list could not be read again\. Try again to read it before adding the phrase again\./);
    const top = screen.getByText(/Couldn.t refresh the hide phrases/).closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(within(top).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(box().value).toBe("");
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    expect(addBtn().disabled).toBe(false);
    expect(seen.reads).toBe(3);
    expect(seen.writes).toHaveLength(1);
  });

  it("the panel's own Try again whose read finds nothing turns the held line into its read form, and Add stays held", async () => {
    serve({ list: (n) => (n === 1 ? ok([P1]) : n === 2 ? fail() : ok([P1])) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await screen.findByText(/and the list could not be read again/);
    const top = screen.getByText(/Couldn.t refresh the hide phrases/).closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(within(top).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/The list above was read again and does not show it\. Add it again anyway: if it was saved, it is not added twice\./)).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Add it again anyway" })).toBeTruthy();
  });

  it("an older read that lands after a newer one does not put its phrases back", async () => {
    let releaseFirst: (r: Response) => void = () => {};
    serve({ list: (n) => (n === 1 ? new Promise<Response>((res) => { releaseFirst = res; }) : ok([])) });
    render(<HidePhrasesPanel />);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    // The add gets no answer and reads the list again (the second read): nothing is there.
    await act(async () => { fireEvent.click(addBtn()); });
    expect(await screen.findByText("No phrases yet.")).toBeTruthy();
    // The first read, started before, lands now with a phrase that has since been retired.
    await act(async () => { releaseFirst(ok([P1])); });
    expect(screen.queryByText(/personal call/)).toBeNull();
    expect(screen.getByText("No phrases yet.")).toBeTruthy();
  });

  it("a Retire with no answer whose read failed settles from its own Try again", async () => {
    serve({ list: (n) => (n === 1 ? ok([P1]) : n === 2 ? fail() : ok([])) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    const said = await screen.findByText(/may have been retired, and the list could not be read again\. Try again to read it\./);
    const line = said.closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, so the phrase may have been retired. The list above was read again: check it.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("a Retire Try again whose read fails again keeps the line and Try again", async () => {
    serve({ list: (n) => (n === 1 ? ok([P1]) : fail()) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    const said = await screen.findByText(/may have been retired, and the list could not be read again/);
    const line = said.closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); });
    expect(await within(line).findByText(/It still did not load\./)).toBeTruthy();
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("two clicks on Add phrase before a re-render send one add", async () => {
    const seen = serve({ list: () => ok([P1]), write: async () => new Response(JSON.stringify({ ok: true, checking: 0 }), { status: 201 }) });
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    const btn = addBtn();
    await act(async () => { btn.click(); btn.click(); });
    expect(seen.writes).toHaveLength(1);
  });
});
