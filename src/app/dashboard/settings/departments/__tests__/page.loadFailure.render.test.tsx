// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The departments settings list (audit 2026-12-15): a failed read says so with a retry instead of claiming the
 * company has no departments; a network error ends the spinner; and the Show archived toggle never lets an
 * older, slower answer replace the newer one.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));

import DepartmentsSettingsPage from "../page";

const dept = (id: string, name: string) => ({ id, name, description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Departments settings list", () => {
  it("a failed read shows an error with a retry, not the empty state", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async () =>
      fail ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ departments: [dept("1", "Sales floor")] })),
    ));
    render(<DepartmentsSettingsPage />);
    expect(await screen.findByText(/Couldn.t load your departments/)).toBeTruthy();
    expect(screen.queryByText(/No departments yet/)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Sales floor")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your departments/)).toBeNull();
  });

  it("a network error ends the spinner", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<DepartmentsSettingsPage />);
    expect(await screen.findByText(/Couldn.t load your departments/)).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("an older answer that arrives after the archived toggle is dropped", async () => {
    let releaseFirst!: () => void;
    const slow = new Promise<void>((r) => (releaseFirst = r));
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("include_archived=1")) {
        return new Response(JSON.stringify({ departments: [dept("2", "Archived floor")] }));
      }
      await slow;
      return new Response(JSON.stringify({ departments: [dept("1", "Old answer")] }));
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.click(screen.getByLabelText(/Show archived/));
    expect(await screen.findByText("Archived floor")).toBeTruthy();
    releaseFirst();
    await new Promise((r) => setTimeout(r, 20));
    await waitFor(() => expect(screen.queryByText("Old answer")).toBeNull());
    expect(screen.getByText("Archived floor")).toBeTruthy();
  });
});
