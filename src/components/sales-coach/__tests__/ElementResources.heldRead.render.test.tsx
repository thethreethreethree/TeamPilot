// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { ElementResourceManager } from "../ElementResources";
import { RUBRIC_ELEMENTS, type Resource } from "@/lib/coach/remote/elementResources";

/**
 * Sweep 2026-12-25: an attach with no answer whose list read failed said to change the title or link to attach it again.
 * Attach now waits behind Try again, which reads the list: a fresh copy clears the form, none offers Attach again anyway,
 * and a read that fails again says so. A found attach is said as a status.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const EL = RUBRIC_ELEMENTS.remote[0]!.id;
const res = (key: string, title: string, url: string): Resource => ({ key, rubric: "remote", elementId: EL, title, url, createdAt: "2026-12-25T00:00:00Z" });
const FAILED = /^The server did not answer, so this may have been attached, and the list could not be read again\. Attach waits until Try again reads it, so it is not attached twice\./;

function serve(reads: Array<Resource[] | "fail">, posts: Array<"drop" | { status: number; body: unknown }> = ["drop"]) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const a = posts[Math.min(st.posts++, posts.length - 1)]!;
      if (a === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(a.body), { status: a.status });
    }
    const r = reads[Math.min(st.reads++, reads.length - 1)]!;
    if (r === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ available: true, canEdit: true, resources: r }));
  }));
  return st;
}
async function attach() {
  render(<ElementResourceManager />);
  const t = (await screen.findByPlaceholderText(/Title, e\.g\./)) as HTMLInputElement;
  fireEvent.change(t, { target: { value: "Price talk" } });
  fireEvent.change(screen.getByPlaceholderText(/https:/), { target: { value: "https://x.test/a" } });
  fireEvent.click(screen.getByRole("button", { name: /Attach/ }));
  return t;
}
const btn = () => screen.getByRole("button", { name: /Attach/ }) as HTMLButtonElement;

describe("ElementResourceManager: an attach whose list read failed", () => {
  it("holds Attach; Try again that fails says so; one that works and finds nothing offers Attach again anyway", async () => {
    const st = serve([[], "fail", "fail", []]);
    const t = await attach();
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    expect(btn().disabled).toBe(true);
    fireEvent.submit(btn().closest("form")!);
    expect(st.posts).toBe(1);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).textContent).toMatch(/It still did not load\./));
    expect(btn().disabled).toBe(true);
    fireEvent.click(within(screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably not attached\. Press Attach again anyway/)).toBeTruthy();
    expect(btn().textContent).toMatch(/Attach again anyway/);
    expect(btn().disabled).toBe(false);
    expect(t.value).toBe("Price talk");
  });
  it("a Try again that finds a fresh copy clears the form and says it went in, as a status", async () => {
    serve([[], "fail", [res("k1", "Price talk", "https://x.test/a")]]);
    const t = await attach();
    fireEvent.click(within((await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    const done = await screen.findByText("The server did not answer, but the resource was attached. It is in the list below.");
    expect(done.closest("[role=status]")).toBeTruthy();
    expect(t.value).toBe("");
    expect(btn().textContent).toMatch(/^\s*Attach$/);
  });
  it("a copy that was there before is not this press", async () => {
    serve([[res("k0", "Price talk", "https://x.test/a")], "fail", [res("k0", "Price talk", "https://x.test/a")]]);
    await attach();
    fireEvent.click(within((await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably not attached/)).toBeTruthy();
  });
  it("a later remove's refusal is its own alert, with no Try again left from the held attach", async () => {
    serve([[res("k0", "Old talk", "https://x.test/o")], "fail"], ["drop", { status: 403, body: { error: "Only a manager can change these." } }]);
    await attach();
    await screen.findByText(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Remove Old talk" }));
    const refused = await screen.findByText("Only a manager can change these.");
    expect(refused.getAttribute("role")).toBe("alert");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("a remove with no answer whose read failed has Try again; a read that still shows it says it was not removed", async () => {
    serve([[res("k0", "Price talk", "https://x.test/a")], "fail", [res("k0", "Price talk", "https://x.test/a")]]);
    render(<ElementResourceManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Price talk" }));
    const line = (await screen.findByText(/may have been removed, and the list could not be read again\./)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(/still shows it, so it was not removed/)).closest("[role=alert]")).toBeTruthy();
  });
});
