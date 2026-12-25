// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Supervisor round 36 and cross-exam round 36 on creating a department: words typed while it saved were wiped, a
 * create that worked followed by a failed read read as a failure, a duplicate refused by the unique index said only
 * "Create failed.", Create stayed live after a lost answer, a read overtaken by a newer one was said as failed, and the
 * hold's "could not be read again" outlived a read that worked.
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
const createBtn = () => screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;

describe("Departments: creating one (round 36)", () => {
  it("a name typed while the create was out stays when it answers", async () => {
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ department: dept("d1", "Field Sales") }));
      }
      return listOf([]);
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    fireEvent.change(nameBox(), { target: { value: "Support" } });
    await act(async () => { release(); });
    await waitFor(() => expect(createBtn().disabled).toBe(false));
    expect(nameBox().value).toBe("Support");
  });

  it("a create that worked, then a read that failed, says the department was made and keeps the list", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ department: dept("d1", "Field Sales") }));
      reads += 1;
      if (reads > 1) return new Response("{}", { status: 500 });
      return listOf([dept("d0", "Support")]);
    }));
    render(<DepartmentsSettingsPage />);
    await screen.findByText("Support");
    fireEvent.change(nameBox(), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    expect((await screen.findByText("“Field Sales” was created, but the list could not be read again. Try again to see it.")).closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.getByText("Support")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your departments/)).toBeNull();
  });

  it("a duplicate refused by the unique index says the department already exists", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ error: "Create failed." }), { status: 500 });
      return listOf([dept("d1", "Field Sales")]);
    }));
    render(<DepartmentsSettingsPage />);
    await screen.findByText("Field Sales");
    fireEvent.change(nameBox(), { target: { value: "field sales" } });
    fireEvent.click(createBtn());
    expect(await screen.findByText("A department named “field sales” already exists. Check the list below.")).toBeTruthy();
    expect(screen.queryByText("Create failed.")).toBeNull();
  });

  // Sweep 2026-12-25: names are unique (0055), so a second create of the same name is refused, never made twice: Create
  // stays live and sends the same department again.
  it("no answer and not in the list read again: says why, and Create sends the same department again", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      return listOf([]);
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    expect((await screen.findByText("The server did not answer, and “Field Sales” is not in the list read just now, so it was probably not created. Press Create to create it: names are unique, so it cannot be created twice.")).getAttribute("role")).toBe("alert");
    expect(createBtn().disabled).toBe(false);
    fireEvent.click(createBtn());
    await waitFor(() => expect(posts).toBe(2));
    expect(nameBox().value).toBe("Field Sales");
  });

  it("a read after a lost answer that a newer read overtook is not said as failed", async () => {
    let reads = 0;
    let releaseSecond: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) {
        await new Promise<void>((r) => { releaseSecond = r; });
        return listOf([]);
      }
      return listOf([]);
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    await waitFor(() => expect(reads).toBe(2));
    // A newer read: Show archived reads the list again while the read after the create is out.
    fireEvent.click(screen.getByLabelText("Show archived"));
    await waitFor(() => expect(reads).toBe(3));
    await act(async () => { releaseSecond(); });
    expect(await screen.findByText("The server did not answer, so “Field Sales” may have been created. Check the list below: names are unique, so pressing Create again cannot make a second one.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("the hold's 'could not be read again' turns once a later read works", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return listOf([]);
    }));
    render(<DepartmentsSettingsPage />);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Field Sales" } });
    fireEvent.click(createBtn());
    expect(await screen.findByText(/and the list could not be read again/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Show archived"));
    expect(await screen.findByText("The server did not answer, so “Field Sales” may have been created. The list below was read again: check it. Names are unique, so pressing Create again cannot make a second one.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  // Cross-exam round 36, M10: a 200 whose body has no list is a failed read, never "no departments".
  it("a 200 with a bad body is said as a failed load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rows: [] }))));
    render(<DepartmentsSettingsPage />);
    expect(await screen.findByText(/Couldn.t load your departments/)).toBeTruthy();
    expect(screen.queryByText(/No departments yet/)).toBeNull();
  });
});
