// @vitest-environment jsdom
/**
 * Re-score (sweep 2026-12-25). A re-score with no answer may have run, and the Re-score button stayed live with the
 * same reason, so one more press ran it twice. The reason box also took typing while it was sent and then closed,
 * losing what was typed.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { PitchScorePanel } from "../PitchScorePanel";

const SCORED = {
  id: "p1", repId: "rep1", sessionId: "sess1", recordedAt: "2026-09-18T16:12:00.000Z", durationS: 660, audioUrl: null,
  outcome: "sold", base: 62.4, bonus: 20, violations: 2, total: 80.4, band: "Strong", qualifying: true,
  notQualifyingReason: null, deliveryScaled: false, rubricVersion: "attfiber-v1",
  sectionPoints: [{ id: "introduction", label: "Introduction", points: 9.5, maxPoints: 12 }], elements: [], events: [], disputes: [],
};
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(post: () => Promise<Response>) {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
    if (u.includes("/pitch-recordings")) return json({ moments: [] });
    if (u.includes("/score-visibility")) return json({ settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
    if (u.includes("/element-resources")) return json({ available: true, resources: [] });
    if (init?.method === "POST") {
      st.posts += 1;
      return new Promise<Response>((resolve, reject) => {
        st.release = () => post().then(resolve, reject);
      });
    }
    return json({ pitch: SCORED });
  }));
  return st;
}

const box = () => screen.getByLabelText(/Why does it need re-scoring/) as HTMLTextAreaElement;
const go = () => screen.getByRole("button", { name: /^Re-score$/ }) as HTMLButtonElement;

async function open() {
  render(<PitchScorePanel sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /Re-score this pitch/ }));
  fireEvent.change(box(), { target: { value: "Wrong call graded" } });
}

describe("Re-score: no answer and what was typed", () => {
  it("no answer: Re-score holds until the reason changes, and says why", async () => {
    const st = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    fireEvent.click(go());
    await act(async () => { st.release(); });
    expect((await screen.findByText(/may have been re-scored\. Check the score above, then change the reason/)).getAttribute("role")).toBe("status");
    expect(go().disabled).toBe(true);
    fireEvent.click(go());
    expect(st.posts).toBe(1);
    fireEvent.change(box(), { target: { value: "Wrong call graded, again" } });
    expect(go().disabled).toBe(false);
  });

  it("the reason box takes no typing while it is sent", async () => {
    const st = serve(() => json({ earlierOverrides: 0 }));
    await open();
    fireEvent.click(go());
    expect(box().readOnly).toBe(true);
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Re-scored\. The previous score is kept/)).toBeTruthy();
  });
});
