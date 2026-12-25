// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor B2 (round 27). A check-in with no answer said "check before trying again", but the digest does not show
 * check-ins, so there was nothing on the page to check. The line now links the task's thread, where a check-in shows,
 * in a new tab so the typed message stays.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import TeamCheckPage from "../team-check/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const row = { userId: "u1", userName: "Tia Park", taskId: "task9", taskTitle: "Launch deck", taskStatus: "Open", taskPriority: "Normal", participantRole: "owner", joinedAt: "2026-12-01", lastEngagedAt: null, engagementCount: 0, daysStale: 5, suggestedNextStep: "Ask what is in the way." };

describe("team check: a check-in with no answer", () => {
  it("says it may have been posted, links the task's thread in a new tab, and keeps the message", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) =>
      init?.method === "POST" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response(JSON.stringify({ rows: [row], staleDays: 4 })))));
    render(<TeamCheckPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Send check-in/ }));
    const box = screen.getByLabelText(/Open the conversation/) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "How is the deck going? Anything I can unblock?" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Send check-in/ }).at(-1)!);
    const line = await screen.findByText(/may have been posted/);
    const link = screen.getByRole("link", { name: "Open the task's thread" });
    expect(link.getAttribute("href")).toBe("/dashboard/operations/task9");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(line.textContent).toMatch(/so it is not sent twice/);
    expect(box.value).toBe("How is the deck going? Anything I can unblock?");
    expect(screen.queryByText(/Send failed/)).toBeNull();
  });
});
