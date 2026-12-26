// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor round 60: the Pipeline's Ask box was a new panel per person (key), so choosing another person's pipeline
 * and coming back threw away a paid answer. One panel per person seen now stays mounted, hidden when not chosen or when
 * the pipeline shown has no deals.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Admin", isCompanyAdminRole: () => true }));
import { KeptAskPipeline } from "../RemotePipeline";

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const shown = (text: string) => screen.queryAllByText(text).some((el) => !el.closest("[hidden]"));

describe("KeptAskPipeline (supervisor round 60)", () => {
  it("keeps the answer across a switch of person and an empty pipeline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: "Openco has stalled.", citations: [], prospects: 1, capped: false }))));
    const onOpen = vi.fn();
    const { rerender } = render(<KeptAskPipeline whose="me" show onOpen={onOpen} />);
    fireEvent.change(screen.getByLabelText("Question about this pipeline"), { target: { value: "Which deals stall?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    await screen.findByText("Openco has stalled.");
    rerender(<KeptAskPipeline whose="rep-2" show onOpen={onOpen} />);
    expect(shown("Openco has stalled.")).toBe(false);
    expect(screen.getAllByLabelText("Question about this pipeline").filter((el) => !el.closest("[hidden]"))).toHaveLength(1);
    rerender(<KeptAskPipeline whose="me" show={false} onOpen={onOpen} />);
    expect(shown("Openco has stalled.")).toBe(false);
    expect(screen.getAllByText("Openco has stalled.")).toHaveLength(1);
    rerender(<KeptAskPipeline whose="me" show onOpen={onOpen} />);
    expect(shown("Openco has stalled.")).toBe(true);
  });
  it("draws nothing for a pipeline never shown with deals", () => {
    render(<KeptAskPipeline whose="me" show={false} onOpen={vi.fn()} />);
    expect(screen.queryByLabelText("Question about this pipeline")).toBeNull();
  });
});
