// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Supervisor round 38 and cross-exam round 38 on creating a department: after a failed first load the list from before
 * was empty, so a same-named department in the list read after a lost create was taken as proof (D3); the held line
 * stayed after the name changed; "Reload the page in a moment" threw away what was typed, where Try again reads the
 * list and keeps the form; a description typed while a create saved is kept.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import DepartmentsSettingsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Dept = { id: string; name: string; description: string | null; archivedAt: string | null; createdAt: string };
const dept = (id: string, name: string): Dept => ({ id, name, description: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" });
const listOf = (rows: Dept[]) => new Response(JSON.stringify({ departments: rows }));
const nameBox = () => screen.getByLabelText("Name") as HTMLInputElement;
const descBox = () => screen.getByLabelText(/Short description/) as HTMLTextAreaElement;
const createBtn = () => screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;

function serve(read: (n: number) => Response, post: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
  const seen = { reads: 0, posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    seen.reads += 1;
    return read(seen.reads);
  }));
  return seen;
}

describe("Departments: creating one (round 38)", () => {
  it("D3: after a failed first load, a same-named department in the list read again is not taken as proof", async () => {
    const seen = serve((n) => (n === 1 ? new Response("{}", { status: 500 }) : listOf([dept("d0", "Field Sales")])));
    render(<DepartmentsSettingsPage />);
    await screen.findByText(/Couldn.t load your departments/);
    fireEvent.change(nameBox(), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    expect(await screen.findByText(/The list read just now shows a department named “Field Sales”, which is this create or an earlier one: either way it exists, and pressing Create again is refused while it does\./)).toBeTruthy();
    expect(screen.queryByText(/was created\. It is in the list below/)).toBeNull();
    expect(nameBox().value).toBe("Field Sales");
    // Names are unique (0055): Create is not held, the server refuses a second one (sweep 2026-12-25).
    expect(createBtn().disabled).toBe(false);
    expect(seen.posts).toBe(1);
  });

  it("the held line goes once the name changes", async () => {
    serve(() => listOf([]));
    render(<DepartmentsSettingsPage />);
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
    fireEvent.change(nameBox(), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    await screen.findByText(/is not in the list read just now, so it was probably not created/);
    fireEvent.change(nameBox(), { target: { value: "Field Sales East" } });
    expect(screen.queryByText(/probably not created/)).toBeNull();
    expect(createBtn().disabled).toBe(false);
  });

  it("a failed re-read offers Try again, which reads the list and keeps what was typed", async () => {
    const seen = serve((n) => (n === 2 ? new Response("{}", { status: 503 }) : listOf([])));
    render(<DepartmentsSettingsPage />);
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
    fireEvent.change(nameBox(), { target: { value: "Field Sales" } });
    fireEvent.change(descBox(), { target: { value: "Door to door" } });
    fireEvent.click(createBtn());
    expect(await screen.findByText(/and the list could not be read again\. Try again to read it\. Names are unique, so pressing Create again cannot make a second one\./)).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, so “Field Sales” may have been created. The list below was read again: check it. Names are unique, so pressing Create again cannot make a second one.")).toBeTruthy();
    expect(seen.reads).toBe(3);
    expect(nameBox().value).toBe("Field Sales");
    expect(descBox().value).toBe("Door to door");
  });

  it("a description typed while the create was out stays when it answers", async () => {
    let release: () => void = () => {};
    serve(() => listOf([]), async () => {
      await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify({ department: dept("d1", "Field Sales") }));
    });
    render(<DepartmentsSettingsPage />);
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
    fireEvent.change(nameBox(), { target: { value: "Field Sales" } });
    fireEvent.change(descBox(), { target: { value: "Door to door" } });
    fireEvent.click(createBtn());
    fireEvent.change(descBox(), { target: { value: "Door to door, east side" } });
    await act(async () => { release(); });
    await waitFor(() => expect(nameBox().value).toBe(""));
    expect(descBox().value).toBe("Door to door, east side");
  });
});
