// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useState } from "react";
import LoadFailedLine from "../LoadFailedLine";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";

/** Try again says it is trying, and a second failure is said, not silent (cross-exam 2026-12-24). */
afterEach(cleanup);

describe("LoadFailedLine", () => {
  it("a retry that fails again says Trying…, then that it still did not load", async () => {
    let settle: (() => void) | null = null;
    render(<LoadFailedLine onRetry={() => new Promise<void>((r) => { settle = r; })}>Couldn&apos;t load the list.</LoadFailedLine>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const busy = screen.getByRole("button", { name: "Trying…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    await act(async () => settle!());
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("a retry that lands removes the line, with no failed-again wording on the way", async () => {
    function Panel() {
      const [failed, setFailed] = useState(true);
      return failed ? (
        <LoadFailedLine onRetry={async () => { await Promise.resolve(); setFailed(false); }}>Couldn&apos;t load the list.</LoadFailedLine>
      ) : (
        <p>Loaded list</p>
      );
    }
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded list")).toBeTruthy();
    expect(screen.queryByText(/still did not load/)).toBeNull();
  });

  it("a retry that returns nothing calls it once and keeps the plain button", () => {
    const onRetry = vi.fn();
    render(<LoadFailedLine onRetry={onRetry}>Couldn&apos;t load.</LoadFailedLine>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("a retry that a newer load replaced goes back to Try again without saying it failed", async () => {
    let settle: ((v: typeof SUPERSEDED) => void) | null = null;
    render(<LoadFailedLine onRetry={() => new Promise<typeof SUPERSEDED>((r) => { settle = r; })}>Couldn&apos;t load the list.</LoadFailedLine>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => settle!(SUPERSEDED));
    expect(screen.queryByText(/still did not load/)).toBeNull();
    expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
