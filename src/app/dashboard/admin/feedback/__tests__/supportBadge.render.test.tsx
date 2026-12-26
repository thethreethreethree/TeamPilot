// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * Admin feedback rows (cross-exam round 50): a report sent to EloState support says what support needs without naming the
 * reader as the one to act, and a screenshot reaches an <img> only as an inline image.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => false }));

import Page from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = (over: Record<string, unknown>) => ({ id: "f1", kind: "bug", title: "Export is blank", body: "Blank PDF", page_path: "/x", payload: {}, status: "open", triaged_at: null, resolved_at: null, resolution_note: null, duplicate_of: null, created_at: "2026-12-26T01:00:00Z", author_name: "Dana", support: null, ...over });

describe("admin feedback rows", () => {
  it("support needing more names the sender, not the admin reading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row({ support: { requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: "need_more_info", events: [] } })] }))));
    render(<Page />);
    expect(await screen.findByText(/EloState: Needs more from the sender/)).toBeTruthy();
    expect(screen.queryByText(/Needs more from you/)).toBeNull();
  });
  it("an inline screenshot shows; a link in its place is not loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row({ payload: { screenshot_data_url: "data:image/png;base64,AAAA" } }), row({ id: "f2", title: "Login loops", payload: { screenshot_data_url: "https://attacker.example/pixel.png" } })] }))));
    render(<Page />);
    // Opened alone, the row whose screenshot is a link shows its body and no image.
    fireEvent.click(await screen.findByText("Login loops"));
    expect(await screen.findByText("Blank PDF")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Screenshot" })).toBeNull();
    fireEvent.click(screen.getByText("Export is blank"));
    await waitFor(() => expect(screen.getByRole("img", { name: "Screenshot" }).getAttribute("src")).toBe("data:image/png;base64,AAAA"));
  });
});
