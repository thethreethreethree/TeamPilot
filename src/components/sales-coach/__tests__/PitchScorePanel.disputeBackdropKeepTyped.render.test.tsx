// @vitest-environment jsdom
/**
 * The dispute form on a scored pitch: a stray click on the backdrop must not wipe a half-written dispute note
 * (2026-12-25). The backdrop goes through `dialogRef.requestClose()`, which holds the first close once something was
 * typed and shows KEEP_TYPED_NOTE; the second click closes. A backdrop wired straight to `onClose` closes at once and
 * loses the note, which no other test caught.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";
import { PitchScorePanel } from "../PitchScorePanel";

const SCORED = {
  id: "p1", repId: "rep1", sessionId: "sess1", recordedAt: "2026-09-18T16:12:00.000Z", durationS: 660, audioUrl: null,
  outcome: "sold", base: 62.4, bonus: 20, violations: 2, total: 80.4, band: "Strong", qualifying: true,
  notQualifyingReason: null, deliveryScaled: false, rubricVersion: "attfiber-v1",
  sectionPoints: [{ id: "introduction", label: "Introduction", points: 9.5, maxPoints: 12 }], elements: [], events: [], disputes: [],
};

const json = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("Pitch score dispute: the backdrop keeps what was typed", () => {
  it("after typing a note, the first backdrop click keeps the dispute open and says so; the second closes it", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (u.includes("/pitch-recordings")) return json({ moments: [] });
      if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
      if (u.includes("/element-resources")) return json({ available: true, resources: [] });
      return json({ pitch: SCORED });
    }));
    render(<PitchScorePanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Dispute a score/i }));
    const dialog = screen.getByRole("dialog", { name: "Dispute a score" });
    fireEvent.input(screen.getByLabelText(/What was wrong/i), { target: { value: "The intro was graded on the wrong call" } });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.getByRole("dialog", { name: "Dispute a score" })).toBeTruthy();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog", { name: "Dispute a score" })).toBeNull();
  });
});
