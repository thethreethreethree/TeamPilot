// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-24 sweep: a create whose answer was lost said "Couldn't reach the server." and the next press used a fresh
 * shift id, so the shift was made twice. The form now keeps one id until the shift is confirmed or the form is reset.
 */

vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import ScheduleBuildPage from "../page";

type Post = { type: string; payload: { shiftId?: string } };

function stubFetch(answers: Array<"drop" | "ok" | { status: number; body: unknown }>) {
  const posts: Post[] = [];
  let n = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
      if (url.includes("/api/schedule/employees")) return ok({ employees: [] });
      if (url.includes("/api/schedule/events") && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)) as Post);
        const a = answers[Math.min(n++, answers.length - 1)]!;
        if (a === "drop") throw new TypeError("Failed to fetch");
        if (a === "ok") return ok({});
        return { ok: false, status: a.status, json: async () => a.body };
      }
      return ok({});
    }),
  );
  return posts;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function fillShift() {
  render(<ScheduleBuildPage />);
  fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-20" } });
  fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
  fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
}
const press = () => fireEvent.click(screen.getByRole("button", { name: /Create shift/ }));

describe("Schedule builder: a create with no answer", () => {
  it("says the shift may have been created, and the next press redefines the same shift", async () => {
    const posts = stubFetch(["drop", "ok"]);
    await fillShift();
    press();
    expect(await screen.findByText(/The server did not answer, so the shift may have been created\. Press Create shift again to finish it: it will not make a second one\./)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: /Create shift/ })).toHaveProperty("disabled", false));
    press();
    await waitFor(() => expect(posts.length).toBe(2));
    expect(posts[0]!.type).toBe("SHIFT_DEFINED");
    expect(posts[1]!.payload.shiftId).toBe(posts[0]!.payload.shiftId);
  });

  it("a confirmed shift lets the next shift have its own id", async () => {
    const posts = stubFetch(["ok"]);
    await fillShift();
    press();
    fireEvent.click(await screen.findByRole("button", { name: /another/i }));
    fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-21" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
    press();
    await waitFor(() => expect(posts.length).toBe(2));
    expect(posts[1]!.payload.shiftId).not.toBe(posts[0]!.payload.shiftId);
  });

  it("a signed-out refusal says the sign-in has ended", async () => {
    stubFetch([{ status: 401, body: { error: "Not authenticated." } }]);
    await fillShift();
    press();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });

  it("a refusal shows the route's own sentence", async () => {
    stubFetch([{ status: 403, body: { error: "Only a manager can perform this action." } }]);
    await fillShift();
    press();
    expect(await screen.findByText("Only a manager can perform this action.")).toBeTruthy();
  });
});
