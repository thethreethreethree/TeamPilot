// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/**
 * Supervisor round 36: a phrase typed while Add phrase saved was wiped when it answered (and a Retire wiped the box
 * too). Cross-exam round 36, M31: a 200 whose body has no list is a failed read.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };

describe("HidePhrasesPanel (round 36)", () => {
  it("a phrase typed while the add saved stays when it answers", async () => {
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ checking: 3 }));
      }
      return new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    const box = screen.getByLabelText("Phrase") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    fireEvent.change(box, { target: { value: "school pickup" } });
    await act(async () => { release(); });
    expect(await screen.findByText(/Added\. Checking the last 3 calls/)).toBeTruthy();
    expect(box.value).toBe("school pickup");
  });

  it("Retire leaves a phrase being typed in the box", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    const box = screen.getByLabelText("Phrase") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "school pickup" } });
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    expect(await screen.findByText(/retired: no new calls will be hidden by it/)).toBeTruthy();
    await waitFor(() => expect(box.value).toBe("school pickup"));
  });

  it("a 200 with a bad body is said as a failed load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rows: [] }))));
    render(<HidePhrasesPanel />);
    expect(await screen.findByText(/Couldn.t load hide phrases/)).toBeTruthy();
    expect(screen.queryByText("No phrases yet.")).toBeNull();
  });
});
