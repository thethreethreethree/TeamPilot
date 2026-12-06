// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { useWarningSince, SinceLine } from "../WarningSince";

/**
 * R17a: each warning says how long it has been on the nightly record; one that appeared since says so; a failed read
 * is said and claims nothing; no deal id means no read at all.
 */
function Harness({ dealId, reasons }: { dealId: string | null; reasons: string[] }) {
  const since = useWarningSince(dealId, reasons);
  return (
    <div>
      {since === "failed" && <p>Couldn&apos;t read when these warnings began.</p>}
      {reasons.map((r) => (
        <div key={r} data-testid={r}>
          <SinceLine since={since && since !== "failed" ? since[r] : undefined} />
        </div>
      ))}
    </div>
  );
}
const serve = (status: number, body: unknown) => {
  const f = vi.fn(async (u: string) => {
    expect(u).toBe("/api/coach/remote/prospects/d1/warning-history");
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WarningSince (R17a)", () => {
  it("allowed: a run of nights reads 'since <day>'; a warning missing from last night reads 'not on the last nightly check'", async () => {
    serve(200, { today: "2026-12-06", days: [{ day: "2026-12-05", reasons: ["gone_quiet"] }, { day: "2026-12-04", reasons: ["gone_quiet"] }] });
    render(<Harness dealId="d1" reasons={["gone_quiet", "no_next_call"]} />);
    await waitFor(() => expect(screen.getByTestId("gone_quiet").textContent).toBe("On every nightly check since Dec 4"));
    expect(screen.getByTestId("no_next_call").textContent).toBe("Not on the last nightly check");
  });
  it("refused: a stale record claims nothing; a failed read is said once and claims nothing", async () => {
    serve(200, { today: "2026-12-06", days: [{ day: "2026-11-30", reasons: ["gone_quiet"] }] });
    render(<Harness dealId="d1" reasons={["gone_quiet"]} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId("gone_quiet").textContent).toBe("");
    cleanup();
    serve(500, { error: "x" });
    render(<Harness dealId="d1" reasons={["gone_quiet"]} />);
    expect(await screen.findByText(/Couldn.t read when these warnings began/)).toBeTruthy();
    expect(screen.getByTestId("gone_quiet").textContent).toBe("");
  });
  it("no deal id (no warnings to explain) reads nothing", async () => {
    const f = serve(200, { today: "2026-12-06", days: [] });
    render(<Harness dealId={null} reasons={[]} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(f).not.toHaveBeenCalled();
  });
  // Review fix: moving to another deal never shows the previous deal's history (or its failure) while the new one loads.
  it("switching deals shows nothing from the previous deal while the new history loads", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (u.includes("/d1/")) return new Response("{}", { status: 500 });
      await new Promise<void>((r) => (release = r));
      return new Response(JSON.stringify({ today: "2026-12-06", days: [{ day: "2026-12-05", reasons: ["gone_quiet"] }] }));
    }));
    const { rerender } = render(<Harness dealId="d1" reasons={["gone_quiet"]} />);
    expect(await screen.findByText(/Couldn.t read when these warnings began/)).toBeTruthy();
    rerender(<Harness dealId="d2" reasons={["gone_quiet"]} />);
    expect(screen.queryByText(/Couldn.t read when these warnings began/)).toBeNull();
    await waitFor(() => expect(release).not.toBeNull());
    release!();
    await waitFor(() => expect(screen.getByTestId("gone_quiet").textContent).toBe("On every nightly check since Dec 5"));
  });
});
