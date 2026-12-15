// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The files search (audit 2026-12-15): typing loads only the file list, not the department, task and team lists each
 * keystroke; and a slow answer for an earlier search never replaces the answer for what is typed now.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import FilesPage from "../page";

const file = (id: string, title: string) => ({
  id, title, description: null, mimeType: "text/plain", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploadedBy: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Files page search", () => {
  it("typing loads only the file list; an earlier search that answers last is dropped", async () => {
    const calls: string[] = [];
    let releaseA!: () => void;
    const slowA = new Promise<void>((r) => (releaseA = r));
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      calls.push(url);
      if (url.startsWith("/api/files?")) {
        const q = new URLSearchParams(url.split("?")[1]).get("q");
        if (q === "a") {
          await slowA;
          return new Response(JSON.stringify({ files: [file("1", "Alpha old answer")] }));
        }
        if (q === "ac") return new Response(JSON.stringify({ files: [file("2", "Acme deck")] }));
        return new Response(JSON.stringify({ files: [] }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
    }));
    render(<FilesPage />);
    const box = await screen.findByPlaceholderText(/search/i);
    fireEvent.change(box, { target: { value: "a" } });
    fireEvent.change(box, { target: { value: "ac" } });
    expect(await screen.findByText("Acme deck")).toBeTruthy();
    releaseA();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Alpha old answer")).toBeNull();
    await waitFor(() => expect(calls.filter((c) => c === "/api/tasks").length).toBe(1));
    expect(calls.filter((c) => c === "/api/team").length).toBe(1);
    expect(calls.filter((c) => c === "/api/departments").length).toBe(1);
  });
});
