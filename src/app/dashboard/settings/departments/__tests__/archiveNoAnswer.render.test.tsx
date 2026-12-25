// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Archiving a department whose answer never came back (supervisor round 28) said "Couldn't reach the server to archive
 * the department." though it may have been archived. It now says so and reads the list again.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import DepartmentsSettingsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(patch: () => Promise<Response>) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return patch();
    reads += 1;
    return new Response(JSON.stringify({ departments: [{ id: "d1", name: "Field Sales", description: null, archived: false, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" }] }));
  }));
  return () => reads;
}

describe("Departments: archiving one", () => {
  it("no answer says it may have been archived and reads the list again", async () => {
    const reads = serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<DepartmentsSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so the department may have been archived. The list below was read again: check it.",
    );
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("a gateway page with no sentence is treated the same way", async () => {
    const reads = serve(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    render(<DepartmentsSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been archived/);
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("no answer and a re-read that works: the line says it was read, and the list shows the new state", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      return new Response(JSON.stringify({ departments: [{ id: "d1", name: reads === 1 ? "Field Sales" : "Field Sales East", description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" }] }));
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so the department may have been archived. The list below was read again: check it.",
    );
    expect(screen.getByText("Field Sales East")).toBeTruthy();
  });

  it("no answer and a re-read that fails: the line says it could not be read, and the list stays on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ departments: [{ id: "d1", name: "Field Sales", description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" }] }));
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    // Supervisor round 38: the line offers Try again (a read that keeps the form), not "Reload the page".
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so the department may have been archived, and the list could not be read again. Try again to read it.Try again",
    );
    expect(reads).toBe(2);
    expect(screen.getByText("Field Sales")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your departments/)).toBeNull();
  });

  it("the route's sentence is shown as it is, without a re-read", async () => {
    const reads = serve(async () => new Response(JSON.stringify({ error: "Admin only." }), { status: 403 }));
    render(<DepartmentsSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Admin only.");
    expect(reads()).toBe(1);
  });
});
