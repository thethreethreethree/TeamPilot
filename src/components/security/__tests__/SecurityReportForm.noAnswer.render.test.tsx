// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor B2 (round 27). The public security form, on no answer, said "check before trying again", but a visitor has
 * nothing to check. It now says the report may have arrived and what a second send costs (a second copy, no more).
 */
import { SecurityReportForm } from "../SecurityReportForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("security report: no answer", () => {
  it("says it may have been received and that sending again only makes a second copy; never 'check'", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const { container } = render(<SecurityReportForm />);
    fireEvent.change(screen.getByLabelText("Summary"), { target: { value: "Another company's list is readable" } });
    fireEvent.change(screen.getByLabelText(/What you found/), { target: { value: "Open /api/x with another company id and it answers." } });
    fireEvent.submit(container.querySelector("form")!);
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(/may have been received/);
    expect(line.textContent).toMatch(/we will simply have it twice/);
    expect(line.textContent).not.toMatch(/Check before trying again/);
    expect((screen.getByLabelText("Summary") as HTMLInputElement).value).toBe("Another company's list is readable");
  });
});
