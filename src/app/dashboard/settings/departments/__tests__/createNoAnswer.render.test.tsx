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
    expect(await screen.findByText("The server did not answer, and “Field Sales” is not in the list read just now, so it was probably not created. Press Create to create it: names are unique, so it cannot be created twice.")).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Field Sales");
  });

  // Supervisor round 36: a new department by this name in the list read again was made: the form clears and says so.
  it("no answer and a re-read that finds it: shows it, clears the name and says it was created", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      return new Response(JSON.stringify({ departments: reads === 1 ? [] : [{ id: "d1", name: "Field Sales", description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" }] }));
    }));
    await createOne();
    expect((await screen.findByText("The server did not answer, but “Field Sales” was created. It is in the list below.")).getAttribute("role")).toBe("status");
    expect(screen.getByText("Field Sales", { selector: "p" })).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });

  it("no answer and a re-read that fails says the list could not be read, and keeps the list on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ departments: [{ id: "d0", name: "Support", description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" }] }));
    }));
    await createOne();
    expect(await screen.findByText("The server did not answer, so “Field Sales” may have been created, and the list could not be read again. Try again to read it. Names are unique, so pressing Create again cannot make a second one.")).toBeTruthy();
    expect(screen.getByText("Support")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your departments/)).toBeNull();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Field Sales");
  });

  it("a gateway failure with no sentence is treated the same way", async () => {
    const reads = serve(new Response("<html>Bad gateway</html>", { status: 502 }));
    await createOne();
    expect(await screen.findByText(/so it was probably not created/)).toBeTruthy();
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
