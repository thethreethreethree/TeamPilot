// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// Remote Sales → Team, laid out as the door-to-door manager page (Moses: "looks exactly like the D2D one"): rubric,
// unscored backlog, dispute queue, then the board, each for phone and video calls (supervisor 2026-12-24).
const seen = vi.hoisted(() => ({ order: [] as string[], rubric: "" as string | undefined }));
vi.mock("@/components/sales-coach/UnscoredBacklog", () => ({ UnscoredBacklog: ({ module }: { module?: string }) => <p>BACKLOG {module}</p> }));
vi.mock("@/components/sales-coach/DisputeQueue", () => ({ DisputeQueue: ({ module }: { module?: string }) => <p>DISPUTES {module}</p> }));
vi.mock("@/components/sales-coach/CoachAssessmentBoard", () => ({ CoachAssessmentBoard: ({ module }: { module?: string }) => <p>BOARD {module}</p> }));
vi.mock("@/components/sales-coach/ScoringRubricSheet", () => ({
  ScoringRubricSheet: ({ version }: { version?: string }) => {
    seen.rubric = version;
    return <p>RUBRIC SHEET</p>;
  },
}));

import RemoteSalesTeamPage from "../page";
import { rubricForChannel } from "@/lib/coach/pitchScore/rubricRegistry";

afterEach(cleanup);

describe("Remote Sales Team page", () => {
  it("is the D2D page's order, over phone and video calls", () => {
    const { container } = render(<RemoteSalesTeamPage />);
    const text = container.textContent ?? "";
    const at = (s: string) => text.indexOf(s);
    expect(at("Scoring rubric")).toBeGreaterThanOrEqual(0);
    expect(at("BACKLOG remote_sales")).toBeGreaterThan(at("Scoring rubric"));
    expect(at("DISPUTES remote_sales")).toBeGreaterThan(at("BACKLOG remote_sales"));
    expect(at("BOARD remote_sales")).toBeGreaterThan(at("DISPUTES remote_sales"));
  });
  it("the rubric button opens the rubric phone and video calls are scored under", () => {
    render(<RemoteSalesTeamPage />);
    expect(screen.queryByText("RUBRIC SHEET")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Scoring rubric" }));
    expect(screen.getByText("RUBRIC SHEET")).toBeTruthy();
    expect(seen.rubric).toBe(rubricForChannel("phone").version);
  });
});
