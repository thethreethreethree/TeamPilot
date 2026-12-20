// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/** C-SEC-26: Protection's Export the company's calls, opened and finished (synthetic result). */
vi.mock("jszip", () => ({ default: class { file() { return this; } folder() { return { file() {} }; } async generateAsync() { return new Blob(["z"]); } } }));
import { CompanyExport } from "@/components/remote-sales/CompanyExport";

describe("capture", () => {
  it("company export", async () => {
    stubBrowserApis();
    URL.createObjectURL = () => "blob:x";
    URL.revokeObjectURL = () => {};
    const c = (id: string) => ({ id: `${id}0000000-1111-4222-8333-444455556666`, startedAt: "2026-12-18T10:00:00Z", endedAt: null, channel: "phone", rep: "Dana", clientLabel: "Acme", outcome: null, dealId: null, transcript: "x", recording: { none: "no recording" } });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ calls: [c("a"), c("b"), c("c")], next: null, skippedHidden: 2 }) })));
    const { container } = render(<div className="p-4"><CompanyExport /></div>);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await screen.findByText(/Downloaded 3 calls/);
    capture("company-export", container, { width: 900, height: 320 });
  });
});
