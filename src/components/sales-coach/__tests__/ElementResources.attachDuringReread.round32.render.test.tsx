// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { ElementResourceManager } from "../ElementResources";

/**
 * Cross-exam round 32, D2: after an attach with no answer, the list is read again before deciding. send() ended its
 * own busy before that read, so Attach was live with nothing holding it and one press attached the link twice.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ElementResourceManager: Attach while the list is read again", () => {
  it("stays off, and a submit then posts nothing", async () => {
    let reads = 0;
    let posts = 0;
    let finishRead: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      reads += 1;
      if (reads === 2) await new Promise<void>((r) => { finishRead = r; });
      return new Response(JSON.stringify({ available: true, canEdit: true, resources: [] }));
    }));
    render(<ElementResourceManager />);
    const t = (await screen.findByPlaceholderText(/Title, e\.g\./)) as HTMLInputElement;
    fireEvent.change(t, { target: { value: "Price talk" } });
    fireEvent.change(screen.getByPlaceholderText(/https:/), { target: { value: "https://x.test/a" } });
    const btn = screen.getByRole("button", { name: /Attach/ }) as HTMLButtonElement;
    fireEvent.click(btn);
    await waitFor(() => expect(reads).toBe(2));
    expect(btn.disabled).toBe(true);
    fireEvent.submit(btn.closest("form")!);
    expect(posts).toBe(1);
    await act(async () => { finishRead(); });
    expect(await screen.findByText(/may have been attached/)).toBeTruthy();
    expect(posts).toBe(1);
  });
});
