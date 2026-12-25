// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 29. Departments (and ClassificationModal's create) re-derive "may have landed" as
 * `res.unknown || typeof said !== "string"` instead of consuming sendJson's verdict (CLAUDE.md §2.2). A 4xx with no JSON
 * sentence (a platform 403/429 page) is a refusal: nothing was created. It is said as "may have been created".
 * `it.fails` passes while the defect is present.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import DepartmentsSettingsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Departments: a refusal with no sentence", () => {
  it("a 429 page with no JSON body is not said as 'may have been created'", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response("Too Many Requests", { status: 429 });
      return new Response(JSON.stringify({ departments: [] }));
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByRole("alert");
    expect(screen.queryByText(/may have been created/)).toBeNull();
  });
});
