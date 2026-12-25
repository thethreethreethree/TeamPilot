// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Clearing the schedule removes every shift. A gateway page or no answer can come after the shifts were removed, so it
 * says they may have been and to check, never "Nothing was changed"; that sentence is kept for a refusal the route said.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
import ScheduleSettingsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NO_ANSWER = "The server did not answer, so the schedule may have been cleared. Open the schedule to check before clearing it again.";
const real = { timezone: "America/Chicago", workweekStart: 0, scheduleName: "Front desk" };
function serve(clear: "throw" | { status: number; body: string }) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) === "/api/schedule/clear" && init?.method === "POST") {
      if (clear === "throw") throw new TypeError("Failed to fetch");
      return new Response(clear.body, { status: clear.status });
    }
    return new Response(JSON.stringify(real), { status: 200 });
  }));
}
async function clearIt() {
  render(<ScheduleSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Clear the schedule/ }));
  fireEvent.click(screen.getByRole("button", { name: /Yes, remove every shift/ }));
}

describe("Schedule settings: clearing with no answer", () => {
  it.each([["a dropped connection", "throw" as const], ["a gateway page", { status: 504, body: "<html>Gateway Timeout</html>" }]])("%s: says it may have been cleared", async (_l, answer) => {
    serve(answer);
    await clearIt();
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
  });
  it("a refusal with no sentence of its own says nothing was changed", async () => {
    serve({ status: 409, body: "{}" });
    await clearIt();
    expect(await screen.findByText("Couldn't clear the schedule. Nothing was changed.")).toBeTruthy();
  });
  it("a cut-off success says it was cleared", async () => {
    serve({ status: 200, body: "" });
    await clearIt();
    expect(await screen.findByText("The schedule was cleared. Your staff are unchanged.")).toBeTruthy();
  });
  it("a signed-out answer says the sign-in has ended", async () => {
    serve({ status: 401, body: JSON.stringify({ error: "Not authenticated." }) });
    await clearIt();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
