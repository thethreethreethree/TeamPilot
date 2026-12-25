// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Sweep 2026-12-25 (cross-exam round 40): a create that worked whose read failed says so with Try again; a Try again
 * whose read works turns that notice into the form that says the department is in the list.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import DepartmentsSettingsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Dept = { id: string; name: string; description: string | null; archivedAt: string | null; createdAt: string };
const dept = (id: string, name: string): Dept => ({ id, name, description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" });
const listOf = (rows: Dept[]) => new Response(JSON.stringify({ departments: rows }));
const FAILED = "“Field Sales” was created, but the list could not be read again. Try again to see it.";

function serve(read: (n: number) => Response) {
  const seen = { reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ department: dept("d1", "Field Sales") }));
    seen.reads += 1;
    return read(seen.reads);
  }));
  return seen;
}

async function createOne() {
  render(<DepartmentsSettingsPage />);
  await screen.findByText("Support");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Field Sales" } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  return screen.findByText(FAILED);
}

describe("Departments: Try again after a create whose read failed (round 40)", () => {
  it("a Try again whose read works says the department is in the list", async () => {
    serve((n) => (n === 2 ? new Response("{}", { status: 500 }) : listOf(n === 1 ? [dept("d0", "Support")] : [dept("d0", "Support"), dept("d1", "Field Sales")])));
    const said = await createOne();
    const line = said.closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(line.querySelector("button") as HTMLButtonElement); });
    const settled = await screen.findByText("“Field Sales” was created. It is in the list below.");
    expect(settled.getAttribute("role")).toBe("status");
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a Try again whose read fails again keeps the notice and its Try again", async () => {
    serve((n) => (n === 1 ? listOf([dept("d0", "Support")]) : new Response("{}", { status: 500 })));
    const said = await createOne();
    const line = said.closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(line.querySelector("button") as HTMLButtonElement); });
    expect(await screen.findByText(/was created, but the list could not be read again\. Try again to see it\. It still did not load\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
