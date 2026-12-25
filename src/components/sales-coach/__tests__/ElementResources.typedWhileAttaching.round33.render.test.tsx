// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ElementResourceManager } from "../ElementResources";

/**
 * Supervisor round 33 (broken 3 and 7) and cross-exam D5: the next resource typed while one attached was wiped when it
 * answered, and with no answer the hold landed on it though it was never sent. Two attaches in a row both send (ER3).
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(post: "ok" | "drop") {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      await new Promise<void>((r) => { st.release = r; });
      if (post === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify({ available: true, canEdit: true, resources: [] }));
  }));
  render(<ElementResourceManager />);
  return st;
}
const title = () => screen.getByPlaceholderText(/Title, e\.g\./) as HTMLInputElement;
const link = () => screen.getByPlaceholderText(/https:/) as HTMLInputElement;
const attachBtn = () => screen.getByRole("button", { name: /Attach/ }) as HTMLButtonElement;
async function attachThenType() {
  await screen.findByPlaceholderText(/Title, e\.g\./);
  fireEvent.change(title(), { target: { value: "Price talk" } });
  fireEvent.change(link(), { target: { value: "https://x.test/a" } });
  fireEvent.click(attachBtn());
  fireEvent.change(title(), { target: { value: "Closing script" } });
  fireEvent.change(link(), { target: { value: "https://x.test/b" } });
}

describe("ElementResourceManager: the next resource typed while one attaches", () => {
  it("is kept when the attach answers, and attaches in turn", async () => {
    const st = mount("ok");
    await attachThenType();
    await act(async () => { st.release(); });
    expect(title().value).toBe("Closing script");
    expect(link().value).toBe("https://x.test/b");
    expect(attachBtn().disabled).toBe(false);
    fireEvent.click(attachBtn());
    expect(st.posts).toBe(2);
  });

  it("is not held when the attach got no answer; only what was sent is", async () => {
    const st = mount("drop");
    await attachThenType();
    await act(async () => { st.release(); });
    await screen.findByText(/probably not attached/);
    expect(attachBtn().disabled).toBe(false);
    expect(attachBtn().textContent).toMatch(/^\s*Attach$/);
    fireEvent.change(title(), { target: { value: "Price talk" } });
    fireEvent.change(link(), { target: { value: "https://x.test/a" } });
    expect(attachBtn().textContent).toMatch(/Attach again anyway/);
  });
});
