// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/**
 * Sweep 2026-12-25: when another line took the held line's place, the reason left behind said "change the phrase to
 * add it again", though the person may want the same phrase. Now it says what the last read showed: a read that worked
 * offers Add it again anyway; a failed one keeps Add off behind a Try again that reads and settles it. A refusal is an
 * alert; news is a status.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };
const ok = (phrases: unknown[]) => new Response(JSON.stringify({ phrases, hiddenCalls: [] }));
const box = () => screen.getByLabelText("Phrase") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: "Add phrase" }) as HTMLButtonElement;

function serve(list: (n: number) => Response | Promise<Response>, del: () => Response = () => new Response(JSON.stringify({ ok: true }))) {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
    if (init?.method === "DELETE") return del();
    seen.reads += 1;
    return list(seen.reads);
  }));
  return seen;
}

describe("HidePhrasesPanel: the held reason after another line", () => {
  it("a read that worked: the reason left behind offers Add it again anyway, never changing the phrase", async () => {
    serve(() => ok([P1]));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await screen.findByText(/The list above was read again and does not show it/);
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    expect((await screen.findByText(/retired: no new calls/)).getAttribute("role")).toBe("status");
    const standing = screen.getByText("This phrase may have been saved already, but the list read again did not show it. Press Add it again anyway to add it.");
    expect(standing.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("button", { name: "Add it again anyway" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/change the phrase/);
  });

  it("a failed read: the reason left behind holds Add and its Try again settles it", async () => {
    const seen = serve((n) => (n === 1 || n >= 4 ? ok([P1]) : new Response("{}", { status: 500 })));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    await screen.findByText(/the list could not be read again/);
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    const standing = await screen.findByText(/This phrase may have been saved already, and the list could not be read again\. Add phrase waits until Try again reads it\./);
    expect(addBtn().disabled).toBe(true);
    const tries = screen.getAllByRole("button", { name: "Try again" });
    fireEvent.click(tries[tries.length - 1]!);
    expect(await screen.findByRole("button", { name: "Add it again anyway" })).toBeTruthy();
    expect(standing.isConnected ? standing.textContent : "").not.toMatch(/could not be read again\. Add phrase waits/);
    expect(seen.posts).toBe(1);
  });

  it("a refusal is an alert", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ error: "A phrase is 3 to 120 characters." }), { status: 400 });
      return ok([P1]);
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(box(), { target: { value: "doctor appointment" } });
    fireEvent.click(addBtn());
    expect((await screen.findByText("A phrase is 3 to 120 characters.")).getAttribute("role")).toBe("alert");
  });
});
