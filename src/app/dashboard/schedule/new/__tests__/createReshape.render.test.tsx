// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * Round 27 review. (1) Someone unticked after a lost press stayed assigned: the same shift id redefines the same shift,
 * and the assignment from the press before was kept. The next press now takes them off. (2) A gateway page with no
 * sentence said "Couldn't create the shift.", which reads as nothing made; it now says the shift may have been created.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
import ScheduleBuildPage from "../page";

type Post = { type: string; payload: { shiftId?: string; employeeId?: string } };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function stub(answer: (p: Post, n: number) => "drop" | "ok" | { status: number; body: unknown }) {
  const posts: Post[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Ana", status: "active" }, { id: "e2", name: "Ben", status: "active" }] });
    if (url.includes("/api/schedule/events") && init?.method === "POST") {
      const p = JSON.parse(String(init.body)) as Post;
      posts.push(p);
      const a = answer(p, posts.length);
      if (a === "drop") throw new TypeError("Failed to fetch");
      if (a === "ok") return ok({});
      return { ok: false, status: a.status, json: async () => a.body };
    }
    return ok({ impacts: [] });
  }));
  return posts;
}
async function fill() {
  render(<ScheduleBuildPage />);
  fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-20" } });
  fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
  fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
}
const press = () => fireEvent.click(screen.getByRole("button", { name: /Create shift/ }));

describe("Schedule builder: a press after a lost answer", () => {
  it("takes someone unticked since off the same shift, and assigns who is ticked now", async () => {
    // Press 1: the shift is defined, then Ana's assignment gets no answer.
    const posts = stub((p, n) => (n === 2 ? "drop" : "ok"));
    await fill();
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    press();
    await screen.findByText(/may have been created/);
    // Ana unticked, Ben ticked, pressed again.
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Ben" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Create shift/ })).toHaveProperty("disabled", false));
    press();
    await screen.findByText(/Shift created/);
    const shiftId = posts[0]!.payload.shiftId;
    expect(posts.filter((p) => p.type === "SHIFT_DEFINED").every((p) => p.payload.shiftId === shiftId)).toBe(true);
    expect(posts).toContainEqual({ type: "EMPLOYEE_ASSIGNED", payload: { shiftId, employeeId: "e2" } });
    expect(posts).toContainEqual({ type: "EMPLOYEE_UNASSIGNED", payload: { shiftId, employeeId: "e1" } });
  });

  it("a person still ticked is not taken off", async () => {
    const posts = stub((p, n) => (n === 2 ? "drop" : "ok"));
    await fill();
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    press();
    await screen.findByText(/may have been created/);
    await waitFor(() => expect(screen.getByRole("button", { name: /Create shift/ })).toHaveProperty("disabled", false));
    press();
    await screen.findByText(/Shift created/);
    expect(posts.some((p) => p.type === "EMPLOYEE_UNASSIGNED")).toBe(false);
  });

  it("a gateway page with no sentence says the shift may have been created", async () => {
    stub(() => ({ status: 502, body: null }));
    await fill();
    press();
    expect(await screen.findByText(/The server did not answer, so the shift may have been created/)).toBeTruthy();
    expect(screen.queryByText("Couldn't create the shift.")).toBeNull();
  });

  it("a refusal with the route's sentence still shows that sentence", async () => {
    stub(() => ({ status: 403, body: { error: "Only a manager can perform this action." } }));
    await fill();
    press();
    expect(await screen.findByText("Only a manager can perform this action.")).toBeTruthy();
  });

  // Cross-exam round 28: Build another starts a new shift, so who was sent to the last one must be forgotten too, or the
  // next shift sends "take off" for people who were never on it.
  it("Build another forgets who was sent to the last shift", async () => {
    const posts = stub(() => "ok");
    await fill();
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    press();
    fireEvent.click(await screen.findByRole("button", { name: /Build another/ }));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-21" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Ben" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Create shift/ })).toHaveProperty("disabled", false));
    press();
    await waitFor(() => expect(posts.filter((p) => p.type === "SHIFT_DEFINED").length).toBe(2));
    await screen.findByRole("button", { name: /Build another/ });
    const second = posts.filter((p) => p.type === "SHIFT_DEFINED")[1]!.payload.shiftId;
    expect(second).not.toBe(posts[0]!.payload.shiftId);
    expect(posts.some((p) => p.type === "EMPLOYEE_UNASSIGNED")).toBe(false);
  });
});
