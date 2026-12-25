// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/**
 * Cross-exam round 39 on a forecast save with no answer.
 *  · D6: after a failed re-read, Save waits and Try again reads in place; "Save again anyway" comes only after a read
 *    that worked shows nothing.
 *  · Survivor 10: a target is set, not appended, so its line never says "this amount is not in the forecast".
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(reads: Array<"fail" | "empty" | "landed">, isManager = false) {
  const st = { posts: 0, after: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    const kind = st.posts === 0 ? "empty" : reads[Math.min(st.after++, reads.length - 1)]!;
    if (kind === "fail") return new Response("{}", { status: 500 });
    const submissions = kind === "landed" ? [{ userId: "me", period: "2026-Q4", category: "commit", amount: 9000, createdAt: "2026-11-27T10:00:00Z" }] : [];
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions, targets: [] }));
  }));
  render(<ForecastBoard deals={[]} people={["me"]} isManager={isManager} nameOf={() => null} today="2026-11-27" />);
  return st;
}
async function submit(amount: string) {
  fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: amount } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
const heldTry = () => {
  const line = screen.getByText(/the forecast could not be read again/).closest("[role=alert]") as HTMLElement;
  return Array.from(line.querySelectorAll("button")).find((b) => b.textContent === "Try again")!;
};

describe("ForecastBoard, cross-exam round 39", () => {
  it("D6: Try again after a failed read finds the save landed and says so", async () => {
    const st = mount(["fail", "landed"]);
    await submit("9000");
    await screen.findByText(/Save waits, because pressing it again/);
    fireEvent.click(heldTry());
    expect(await screen.findByText("Saved $9,000. The answer was lost on the way back, but it is in the forecast.")).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("D6: Try again whose read shows nothing then offers Save again anyway", async () => {
    mount(["fail", "empty"]);
    await submit("9000");
    await screen.findByText(/Save waits, because pressing it again/);
    fireEvent.click(heldTry());
    expect(await screen.findByText(/so it was probably not saved\. Press Save again anyway/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Save again anyway" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("survivor 10: a target with no answer says it sets the same target, never that the amount is not in the forecast", async () => {
    mount(["empty"], true);
    fireEvent.click((await screen.findAllByRole("button", { name: "Set" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/this target may have been saved\. The forecast was read again: check it\. Saving it again anyway sets the same target/)).toBeTruthy();
    expect(screen.queryByText(/this amount is not in the forecast/)).toBeNull();
  });

  it("D6: a target whose read failed still offers Save again anyway, since it sets the same value", async () => {
    mount(["fail"], true);
    fireEvent.click((await screen.findAllByRole("button", { name: "Set" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "5000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/this target may have been saved, and the forecast could not be read again/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
