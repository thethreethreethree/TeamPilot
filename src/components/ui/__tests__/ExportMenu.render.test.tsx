// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/** Review 2026-12-15: a refused export said "Export started" and navigated the tab to a raw error page. */
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
import ExportMenu from "../ExportMenu";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("ExportMenu", () => {
  it("a refused export says why and does not claim it started", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Couldn't export your tasks. Nothing was downloaded; try again." }), { status: 500 })));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ExportMenu entity="tasks" />);
    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Export failed", "Couldn't export your tasks. Nothing was downloaded; try again."));
    expect(toast.success).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
  it("a file that comes back is saved and then confirmed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("id\n1", { status: 200, headers: { "content-disposition": 'attachment; filename="tasks.csv"' } })));
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<ExportMenu entity="tasks" />);
    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(click).toHaveBeenCalledTimes(1);
  });
});
