// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Review 2026-12-15: the app, dashboard and Care error boundaries printed the crash text in a red code box, so a
 * customer read "TypeError: Cannot read properties of undefined (reading 'map')". The text goes to the console; the
 * screen keeps a plain sentence and the reference support needs.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import AppError from "../error";
import DashboardError from "../dashboard/error";
import CareError from "../dashboard/care/error";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const crash = Object.assign(new TypeError("Cannot read properties of undefined (reading 'map')"), { digest: "4108223567" });

describe.each([
  ["app", AppError],
  ["dashboard", DashboardError],
  ["care", CareError],
] as const)("the %s error boundary", (_, Boundary) => {
  it("does not show the crash text, and gives the reference", () => {
    render(<Boundary error={crash} reset={() => {}} />);
    expect(document.body.textContent).not.toContain("Cannot read properties");
    expect(screen.getByText("4108223567")).toBeTruthy();
    expect(console.error).toHaveBeenCalled();
  });
  it("shows no reference line when there is no digest", () => {
    render(<Boundary error={new Error("boom")} reset={() => {}} />);
    expect(document.body.textContent).not.toContain("boom");
    expect(document.body.textContent).not.toContain("reference");
  });
});
