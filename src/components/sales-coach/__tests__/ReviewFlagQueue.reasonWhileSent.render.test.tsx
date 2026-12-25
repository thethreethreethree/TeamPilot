// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ReviewFlagQueue } from "../ReviewFlagQueue";
import type { ReviewFlag } from "@/lib/coach/assessment/reviewFlags";

/** The reason box took typing while the answer was sent, then closed and lost it (sweep 2026-12-25). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const flag: ReviewFlag = {
  pitchId: "p1", repId: "rep-1", repName: "Anthony A.", itemId: "viol.rude", label: "Rude, dismissive, or condescending to the customer",
  deduction: 10, recordedAt: "2026-09-17T16:00:00.000Z", evidence: "Cut the customer off.", atSeconds: 312,
};

describe("ReviewFlagQueue: the reason while it is sent", () => {
  it("is read-only while the answer is out, and editable before", async () => {
    let release = () => {};
    vi.stubGlobal("fetch", vi.fn(async () => {
      await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify({}));
    }));
    render(<ReviewFlagQueue flags={[flag]} onReviewed={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const box = screen.getByPlaceholderText(/the rep reads this/) as HTMLInputElement;
    expect(box.readOnly).toBe(false);
    fireEvent.change(box, { target: { value: "Heard it, it stands" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm it stands" }));
    expect(box.readOnly).toBe(true);
    await act(async () => { release(); });
    expect(await screen.findByText(/Confirmed\. The deduction stands/)).toBeTruthy();
  });
});
