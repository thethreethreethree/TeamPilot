// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Creating a department (2026-12-24 sweep). No answer said "Check your connection and try again", and trying again
 * made a second department. It now says the department may have been created, reads the list again and keeps the form.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import DepartmentsSettingsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(post: "drop" | Response) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { if (post === "drop") throw new TypeError("Failed to fetch"); return post; }
    reads += 1;
    return new Response(JSON.stringify({ departments: [] }));
  }));
  return () => reads;
}
async function createOne() {
  render(<DepartmentsSettingsPage />);
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
}

describe("Departments: creating one", () => {
  it("no answer says it may have been created, reads the list again and keeps the name", async () => {
    const reads = serve("drop");
    await createOne();
    expect(await screen.findByText("The server did not answer, so “Field Sales” may have been created. Check the list below before creating it again.")).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Field Sales");
  });

  it("a gateway failure with no sentence is treated the same way", async () => {
    const reads = serve(new Response("<html>Bad gateway</html>", { status: 502 }));
    await createOne();
    expect(await screen.findByText(/may have been created/)).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("the route's sentence is shown as it is, without a re-read", async () => {
    const reads = serve(new Response(JSON.stringify({ error: "Admin only." }), { status: 403 }));
    await createOne();
    expect(await screen.findByText("Admin only.")).toBeTruthy();
    expect(reads()).toBe(1);
  });

  it("a signed-out refusal says the sign-in has ended", async () => {
    serve(new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    await createOne();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
