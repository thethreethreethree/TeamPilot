// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * The AI personality Save says what happened (2026-12-24, the same flaw as the widget settings): no answer was an
 * unhandled rejection that said nothing, and a refusal said only "Couldn't save". The edits stay in the form.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[], success: [] as string[] }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: (m: string) => toasts.success.push(m), error: (m: string) => toasts.error.push(m), info: vi.fn() }) }));
vi.mock("@/components/care/SettingsTabs", () => ({ SettingsTabs: () => null }));
vi.mock("@/components/care/AdaptiveKnowledgePanel", () => ({ AdaptiveKnowledgePanel: () => null }));
vi.mock("@/components/care/JeffGuidancePanel", () => ({ JeffGuidancePanel: () => null }));
vi.mock("@/components/sales-coach/DocUploadButton", () => ({ DocUploadButton: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/care/settings/ai", useSearchParams: () => new URLSearchParams() }));

import Page from "../page";

const CONFIG = { ai_name: "Ava", ai_product_context: null, ai_tone: "warm", ai_response_length: "short" };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; toasts.success.length = 0; });

async function saveWith(patch: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "PATCH" ? patch() : String(u) === "/api/care/agent/tenant" ? new Response(JSON.stringify({ config: CONFIG }), { status: 200 }) : new Response("{}", { status: 404 }))));
  render(<Page />);
  await settle();
  fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Maya" } });
  fireEvent.click(screen.getByRole("button", { name: /Save personality/ }));
  await settle();
}

describe("AI personality Save", () => {
  const NO_ANSWER = "The server did not answer, so the settings may or may not have been saved. Your edits are still here, and saving them again is safe.";
  it("no answer says the settings may or may not have saved, and keeps the edits (sweep 2026-12-26)", async () => {
    await saveWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(toasts.error).toEqual([NO_ANSWER]);
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Maya");
  });

  it("a refusal says the route's sentence", async () => {
    await saveWith(async () => new Response(JSON.stringify({ error: "Only an admin can change the AI." }), { status: 403 }));
    expect(toasts.error).toContain("Couldn't save — Only an admin can change the AI.");
  });

  it("a refusal with no sentence still says it did not save", async () => {
    await saveWith(async () => new Response("", { status: 400 }));
    expect(toasts.error).toContain("Couldn't save.");
  });

  it("a gateway page with no sentence may have saved: it says so, not that it did not save (sweep 2026-12-26)", async () => {
    await saveWith(async () => new Response("<html>502</html>", { status: 502 }));
    expect(toasts.error).toEqual([NO_ANSWER]);
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Maya");
  });

  it("a save whose answer is cut off still saved: it says so and keeps what was sent", async () => {
    await saveWith(async () => new Response("{\"config\": {", { status: 200 }));
    expect(toasts.error).toEqual([]);
    expect(toasts.success).toContain("Saved");
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Maya");
  });

  it("a save whose answer is cut off keeps the product context that was sent, not a blank one", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "PATCH" ? new Response("{\"config\": {", { status: 200 }) : String(u) === "/api/care/agent/tenant" ? new Response(JSON.stringify({ config: CONFIG }), { status: 200 }) : new Response("{}", { status: 404 }))));
    render(<Page />);
    await settle();
    fireEvent.change(screen.getByLabelText("Product context"), { target: { value: "We sell gate repairs in Austin." } });
    fireEvent.click(screen.getByRole("button", { name: /Save personality/ }));
    await settle();
    expect(toasts.success).toContain("Saved");
    expect((screen.getByLabelText("Product context") as HTMLTextAreaElement).value).toBe("We sell gate repairs in Austin.");
  });
});
