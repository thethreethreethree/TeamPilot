// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** Coaching mode edits PDF (2026-12-20), Role-play "lets have it simple · take reds out": nothing deleted, the crossed parts closed. */
const mgr = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => mgr.on }));
const marker = vi.hoisted(() => (t: string) => {
  const Marker = () => <p>{t}</p>;
  Marker.displayName = `Marker(${t})`;
  return Marker;
});
vi.mock("@/components/sales-coach/TrainingManager", () => ({ TrainingManager: marker("SCENARIOS") }));
vi.mock("@/components/sales-coach/CoachingPlans", () => ({ CoachingPlans: marker("PLANS") }));
vi.mock("@/components/sales-coach/TrainingImpact", () => ({ TrainingImpact: marker("IMPACT") }));
vi.mock("@/components/sales-coach/AssignedPractice", () => ({ AssignedPractice: marker("ASSIGNED-PRACTICE") }));
vi.mock("@/components/sales-coach/AssignedCourses", () => ({ AssignedCourses: marker("COURSES") }));
vi.mock("@/components/sales-coach/CourseManager", () => ({ CourseManager: marker("COURSE-MANAGER") }));
vi.mock("@/components/sales-coach/ElementResources", () => ({ ElementResourceManager: marker("RESOURCES") }));
vi.mock("@/components/remote-sales/ObjectionTracker", () => ({ ObjectionTracker: marker("OBJECTIONS") }));
import RemoteSalesTrainingPage from "@/app/dashboard/remote-sales/training/page";

afterEach(cleanup);
const FOLDED = ["PLANS", "COURSES", "OBJECTIONS", "COURSE-MANAGER", "IMPACT", "RESOURCES"];

describe("Role-play", () => {
  it("a manager sees practice and scenarios; plans, objections and courses are closed until opened", () => {
    mgr.on = true;
    render(<RemoteSalesTrainingPage />);
    expect(screen.getByText("ASSIGNED-PRACTICE")).toBeTruthy();
    expect(screen.getByText("SCENARIOS")).toBeTruthy();
    for (const f of FOLDED) expect(screen.queryByText(f)).toBeNull();
    const fold = screen.getByRole("button", { name: "Coaching plans, objections and courses" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold);
    for (const f of FOLDED) expect(screen.getByText(f)).toBeTruthy();
  });
  it("a rep sees their practice; their plans, courses and objections are kept closed", () => {
    mgr.on = false;
    render(<RemoteSalesTrainingPage />);
    expect(screen.getByText("ASSIGNED-PRACTICE")).toBeTruthy();
    expect(screen.queryByText("SCENARIOS")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Coaching plans, objections and courses" }));
    for (const f of ["PLANS", "COURSES", "OBJECTIONS"]) expect(screen.getByText(f)).toBeTruthy();
    for (const f of ["COURSE-MANAGER", "IMPACT", "RESOURCES"]) expect(screen.queryByText(f)).toBeNull();
  });
});
