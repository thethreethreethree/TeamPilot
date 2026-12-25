// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * The widget settings Save says what happened (2026-12-24): no answer was an unhandled rejection that said nothing,
 * and a refusal said only "Couldn't save". The edits stay in the form either way.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[] }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (m: string) => toasts.error.push(m), info: vi.fn() }) }));
vi.mock("@/components/care/SettingsTabs", () => ({ SettingsTabs: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/care/settings/widget", useSearchParams: () => new URLSearchParams() }));

import Page from "../page";

const CONFIG = { company_id: "c1", embed_token: "t", ai_product_context: null, ai_tone: "warm", ai_response_length: "short", ai_name: "Ava", plan: "pro", monthly_conversation_quota: 1000, active: true, allowed_origins: ["https://a.com"], widget_color: "#000000", widget_greeting: "Hi", widget_subtitle: "", widget_position: "bottom-right", widget_logo_url: null, company_display_name: "Acme", reply_signature: "", voice_id: null, business_type: "general" };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });

async function saveWith(patch: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "PATCH" ? patch() : String(u) === "/api/care/agent/tenant" ? new Response(JSON.stringify({ config: CONFIG }), { status: 200 }) : new Response("{}", { status: 404 }))));
  render(<Page />);
  await settle();
  fireEvent.change(screen.getByLabelText("Allowed origins, one per line"), { target: { value: "https://a.com\nhttps://b.com" } });
  fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
  await settle();
}

describe("widget settings Save", () => {
  it("no answer says the settings may not have saved, and keeps the edits", async () => {
    await saveWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(toasts.error).toContain("The server could not be reached, so the settings may not have saved. Your edits are still here: save again.");
    expect((screen.getByLabelText("Allowed origins, one per line") as HTMLTextAreaElement).value).toBe("https://a.com\nhttps://b.com");
  });

  it("a refusal says the route's sentence", async () => {
    await saveWith(async () => new Response(JSON.stringify({ error: "Only an admin can change the widget." }), { status: 403 }));
    expect(toasts.error).toContain("Couldn't save — Only an admin can change the widget.");
  });

  it("a refusal with no sentence still says it did not save", async () => {
    await saveWith(async () => new Response("", { status: 500 }));
    expect(toasts.error).toContain("Couldn't save.");
  });
});
