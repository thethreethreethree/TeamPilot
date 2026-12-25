// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

import { RepGoalPanel } from "../RepGoalPanel";

/**
 * A goal save with no answer (supervisor round 28) said "Couldn't reach the server." though the goal may have been
 * saved. It now says so, and since setting the same goal twice is harmless the fields keep what was typed and Save stays.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(patch: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return patch();
    if (String(url).includes("/team")) return new Response(JSON.stringify({ members: [{ id: "rep-1", full_name: "Pat Rep" }] }));
    return new Response(JSON.stringify({ salesGoal: 2, saleValueCents: null }));
  }));
}
async function saveGoal() {
  render(<RepGoalPanel />);
  await screen.findByRole("option", { name: "Pat Rep" });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "rep-1" } });
  await screen.findByDisplayValue("2");
  fireEvent.change(screen.getByLabelText("Sales per day goal"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: /save goal/i }));
}
const MAY = "The server did not answer, so the goal may have been saved. Press Save again to make sure: saving it twice does no harm.";

describe("rep goal: a save with no answer", () => {
  it("no answer says it may have been saved and keeps what was typed", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await saveGoal();
    expect((await screen.findByRole("alert")).textContent).toBe(MAY);
    expect((screen.getByLabelText("Sales per day goal") as HTMLInputElement).value).toBe("4");
    await waitFor(() => expect((screen.getByRole("button", { name: /save goal/i }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("a gateway page with no sentence is treated the same way", async () => {
    serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    await saveGoal();
    expect((await screen.findByRole("alert")).textContent).toBe(MAY);
  });

  it("the route's sentence is shown as it is", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Only a manager can set goals." }), { status: 403 }));
    await saveGoal();
    expect((await screen.findByRole("alert")).textContent).toBe("Only a manager can set goals.");
  });
});
