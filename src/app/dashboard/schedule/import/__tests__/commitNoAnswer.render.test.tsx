// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-24 sweep: an import whose answer never came back said "Couldn't reach the server.", as if nothing had
 * happened. The import is one transaction that replaces the week, so the page now says it may have gone through and
 * that importing the same file again replaces it rather than adding it twice.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule/import",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/schedule/AssistantPanel", () => ({ AssistantPanel: () => null }));

import ImportPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
function serve(commit: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("/upload/propose")) return ok({ headerCells: ["AUG 16"], codes: ["6-3"], headerDates: ["2026-08-16"], codeMap: {}, notes: "" });
    if (url.includes("/upload/preview")) return ok({ staff: ["ALICE"], shifts: 1, off: 0, unknownCodes: [], willReplace: 0, conflicts: [], readyToCommit: true });
    if (url.includes("/upload/commit")) return commit();
    return ok({});
  }));
}
async function toImport() {
  render(<ImportPage />);
  fireEvent.change(screen.getByLabelText(/Schedule CSV/), { target: { value: "NAME,AUG 16\nALICE,6-3" } });
  fireEvent.click(screen.getByRole("button", { name: /Analyze/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Preview$/ }));
  const btn = await screen.findByRole("button", { name: /Import schedule/ });
  await vi.waitFor(() => expect(btn).toHaveProperty("disabled", false));
  fireEvent.click(btn);
}

describe("Import: committing with no answer", () => {
  it("says it may have gone through and that importing again replaces the week", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await toImport();
    expect(await screen.findByText(/The server did not answer, so the import may have gone through\. .*replaces that week, it does not add it twice\./)).toBeTruthy();
    expect(screen.queryByText(/Couldn't reach the server/)).toBeNull();
  });

  // Supervisor round 27: the import may have committed before a gateway page came back.
  it("a gateway page with no sentence says it may have gone through, never that nothing changed", async () => {
    serve(async () => ({ ok: false, status: 504, json: async () => { throw new SyntaxError("html"); } }));
    await toImport();
    expect(await screen.findByText(/The server did not answer, so the import may have gone through\./)).toBeTruthy();
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
  });

  it("a signed-out refusal says the sign-in has ended", async () => {
    serve(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) }));
    await toImport();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });

  it("a refusal with a reason shows it", async () => {
    serve(async () => ({ ok: false, status: 409, json: async () => ({ error: "Two staff share the name ALICE." }) }));
    await toImport();
    expect(await screen.findByText("Two staff share the name ALICE.")).toBeTruthy();
  });

  // Cross-exam round 28: a 201 proves the import landed; counts cut off on the way back are not "may have gone through".
  it("a 201 whose counts were cut off says it went through and points to the schedule", async () => {
    serve(async () => ({ ok: true, status: 201, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } }));
    await toImport();
    expect(await screen.findByText(/The import went through, but its counts were cut off on the way back\./)).toBeTruthy();
    expect(screen.queryByText(/may have gone through/)).toBeNull();
    expect(screen.getByRole("link", { name: /View the schedule/ })).toBeTruthy();
  });

  it("a 201 with counts shows them", async () => {
    serve(async () => ({ ok: true, status: 201, json: async () => ({ staffCreated: 1, shiftsCreated: 3, assignmentsCreated: 3 }) }));
    await toImport();
    expect(await screen.findByText(/1 new staff, 3 shifts, 3 assignments/)).toBeTruthy();
  });
});
