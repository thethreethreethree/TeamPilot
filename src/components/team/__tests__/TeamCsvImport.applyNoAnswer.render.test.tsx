// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamCsvImport } from "../TeamCsvImport";
import { MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

/**
 * Supervisor I6 (round 27). After an apply with no answer the old plan stayed with Import still live, so a second press
 * applied rows that may already be done. The file is now previewed again: the plan shows what is left, or, when that
 * preview fails too, there is no plan and no Import until the file is chosen again.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { status: 200 }));
const down = () => Promise.reject(new TypeError("Failed to fetch"));
const before = [
  { line: 2, email: "a@x.co", person: "invite", role: "staff", manager: null },
  { line: 3, email: "b@x.co", person: "invite", role: "staff", manager: null },
];

async function chooseAndApply() {
  render(<TeamCsvImport onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Import a team from a CSV file/ }));
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["email\na@x.co\nb@x.co"], "team.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: () => Promise.resolve("email\na@x.co\nb@x.co") });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: /Import \(2 changes\)/ }));
}

describe("team CSV import: an apply with no answer", () => {
  it("previews the file again, so the plan and its Import show only what is left", async () => {
    let previews = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (!u.includes("/api/team/import")) return ok({ members: [] });
      const b = JSON.parse(String(init?.body ?? "{}")) as { apply?: boolean };
      if (b.apply) return down();
      previews++;
      // The second preview is after the first invite landed: only b@x.co is left to invite.
      return ok({ plan: previews === 1 ? before : [{ ...before[0], person: "pending" }, before[1]], errors: [], warnings: [] });
    }));
    await chooseAndApply();
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    await waitFor(() => expect(previews).toBe(2));
    expect(await screen.findByRole("button", { name: /Import \(1 change\)/ })).toBeTruthy();
    expect(screen.getByText(/plan below shows only what is left/)).toBeTruthy();
  });

  it("when that preview fails too, there is no plan and no Import until the file is chosen again", async () => {
    let previews = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (!u.includes("/api/team/import")) return ok({ members: [] });
      const b = JSON.parse(String(init?.body ?? "{}")) as { apply?: boolean };
      if (b.apply) return down();
      previews++;
      return previews === 1 ? ok({ plan: before, errors: [], warnings: [] }) : down();
    }));
    await chooseAndApply();
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    await waitFor(() => expect(previews).toBe(2));
    expect(await screen.findByText(/could not be checked again just now/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Import \(/ })).toBeNull();
  });

  // Cross-exam round 28 (TC3): the "could not be checked again" line asks the person to choose the file again. A file
  // input only reports a change when its value changes, so it is cleared once read, or choosing the same file did nothing.
  it("clears the file box once the file is read, so the same file can be chosen again", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok({ plan: before, errors: [], warnings: [] })));
    render(<TeamCsvImport onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Import a team from a CSV file/ }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const set = vi.fn();
    Object.defineProperty(input, "value", { configurable: true, get: () => "C:\\fakepath\\team.csv", set });
    const file = new File(["email\na@x.co"], "team.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve("email\na@x.co\nb@x.co") });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByRole("button", { name: /Import \(2 changes\)/ });
    expect(set).toHaveBeenCalledWith("");
  });
});
