// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A lesson marked done whose refresh failed said to reload the page to see the next step (2026-12-24 sweep). Try again on
 * the refresh line now reads the course again and opens the next step, as a refresh that worked would have.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { AssignedCourses } from "../AssignedCourses";

const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const step = (uid: string, title: string, done: boolean) => ({ uid, title, body: `Body of ${title}`, done, kind: "lesson" });
const course = (firstDone: boolean) => ({
  available: true,
  assignments: [{ id: "a1", title: "Discovery", summary: null, assignedByName: "Max", dueAt: "2999-01-01T00:00:00Z", done: firstDone ? 1 : 0, total: 2, state: firstDone ? "in_progress" : "not_started", steps: [step("s1", "Open well", firstDone), step("s2", "Ask why", false)] }],
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function markFirstDone(reads: Array<() => Promise<unknown>>) {
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
    if (init?.method === "PUT") return ok({ ok: true });
    return (reads.shift() ?? (() => ok(course(true))))();
  }));
  render(<AssignedCourses />);
  fireEvent.click(await screen.findByRole("button", { name: /Discovery/ }));
  // Opening the course opens its first step not done.
  expect(screen.getByText("Body of Open well")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
  await screen.findByText(/Saved. Couldn.t refresh your course, so your next step is not open yet/);
}

describe("AssignedCourses — a refresh that failed after a save", () => {
  it("never says to reload; Try again opens the next step and clears the notice", async () => {
    await markFirstDone([() => ok(course(false)), () => ok({}, 500)]);
    expect(screen.queryByText(/reload/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Body of Ask why")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Saved. Couldn.t refresh/)).toBeNull());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("a second failed refresh says so and keeps the notice", async () => {
    await markFirstDone([() => ok(course(false)), () => ok({}, 500), () => ok({}, 500)]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    expect(screen.getByText(/Saved. Couldn.t refresh your course/)).toBeTruthy();
  });
});
