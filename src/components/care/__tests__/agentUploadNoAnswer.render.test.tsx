// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";

/**
 * An agent's attachment whose answer never came back (supervisor round 28). The upload route files the file and posts it
 * to the thread in one step, so a lost answer may have done both. The conversation is read again, so the agent sees
 * whether it is there before uploading it a second time.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("@/components/care/ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/components/care/ResolutionCaptureModal", () => ({ ResolutionCaptureModal: () => null }));
const { uploadToSignedUrl } = vi.hoisted(() => ({ uploadToSignedUrl: vi.fn(async () => ({ error: null })) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl }) } }) }));

import { ConversationsApp } from "../ConversationsApp";

const convo = {
  id: "a", companyId: "c1", status: "open", priority: "normal", subject: "Order for Alpha", assignedAgentId: null, aiResponding: true,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });

describe("an agent attachment with no answer", () => {
  it("says it may have been uploaded and reads the conversation again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url.endsWith("/agent-upload/sign")) return ok({ bucket: "b", storagePath: "p", token: "t" });
      if (url.endsWith("/agent-upload")) throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo] });
      if (url === "/api/care/agent/conversations/a" && !init?.method) { reads++; return ok({ messages: [] }); }
      if (url.endsWith("/events")) return ok({ events: [] });
      return ok({});
    }));
    const { container } = render(<ConversationsApp initialId="a" />);
    await settle(); await settle();
    const before = reads;
    // The composer's attach control is the page's only file input.
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(1);
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["x"], "receipt.png", { type: "image/png" })] } });
    expect(await screen.findByText(/“receipt\.png” may have been uploaded/)).toBeTruthy();
    await settle();
    expect(reads).toBeGreaterThan(before);
  });
});
