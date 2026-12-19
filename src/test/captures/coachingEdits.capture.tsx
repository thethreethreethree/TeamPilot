// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/**
 * Coaching mode edits PDF (2026-12-20): the Profile with Day, a rubric section opened to its items and What I need to
 * work on (Doing well / Coaching focus and the extra averages folded); and the objections with the customer's words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => false,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { RemoteProfile } from "@/components/remote-sales/RemoteProfile";
import { ObjectionTracker } from "@/components/remote-sales/ObjectionTracker";

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const el = (elementId: string, section: string, label: string, maxPoints: number, avgPoints: number, hitRate: number, partialRate: number, missedRate: number) =>
  ({ elementId, section, label, maxPoints, avgPoints, hitRate, partialRate, missedRate, gradedIn: 4 });
const aggregate = {
  pitchesTotal: 4, counted: 4, notCounted: 0, notCountedReasons: {}, totalPoints: 265, avgPitchScore: 66.3, avgBase: 61.3, avgBonus: 5, avgViolations: 0, bestPitchScore: 79,
  sectionAverages: { introduction: 6.8, discovery: 10.5, consulting: 7.8, close: 4.5, transitions: 5, delivery: 26.8 },
  elementStats: [
    el("cl.options", "close", "Options close", 3, 0, 0, 0, 1),
    el("cl.ask", "close", "Ask for the order", 5, 2.5, 0.5, 0, 0.5),
    el("cl.next", "close", "Next step with a date", 4, 2, 0.25, 0.5, 0.25),
    el("cons.shared", "consulting", "Shared vs. dedicated", 4, 2, 0.5, 0, 0.5),
    el("cons.hot", "consulting", "Hot buttons", 4, 2.8, 0.5, 0.4, 0.1),
    el("in.who", "introduction", "Who and what", 3, 1.5, 0.5, 0, 0.5),
    el("in.why", "introduction", "Why we're here", 3, 0.8, 0.25, 0, 0.75),
    el("d.pace", "delivery", "Pace", 5, 5, 1, 0, 0),
  ],
  bonusStats: [], violationStats: [], prizeEligible: false,
};
const said = (seq: number, handled: boolean, text: string, t: number) => ({ sessionId: "s1", seq, handled, text, t, label: "demo 3" });
const objections = {
  available: true, days: 90, calls: 7, callsRead: 5, callsUnusable: 0,
  types: [
    { type: "price", label: "Price", calls: 2, raised: 5, handled: 3, missed: 2, rate: 0.6, examples: [{ sessionId: "s1", seq: 30, t: 440, label: "demo 3" }],
      said: [said(30, false, "I don't have the funds for the $99 right now.", 440), said(12, true, "That's more than I pay today, why would I switch?", 190), said(40, true, "Is there a cheaper plan without the camera?", 610)] },
    { type: "timing", label: "Timing", calls: 1, raised: 1, handled: 1, missed: 0, rate: 1, examples: [], said: [said(55, true, "Can we do this after the holidays?", 702)] },
  ],
};

describe("capture", () => {
  it("coaching profile and objections after the 2026-12-20 edits", async () => {
    stubBrowserApis();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("pitch-score/breakdown")) return ok({ aggregate, outcomes: { sold: 0, withOutcome: 0 } });
      if (url.includes("/api/coach/remote/objections")) return ok(objections);
      return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
    }));
    const { container } = render(
      <div className="p-4 space-y-6">
        <RemoteProfile />
        <ObjectionTracker />
      </div>,
    );
    await screen.findByRole("region", { name: "What I need to work on" });
    await screen.findByText(/handled 3 · missed 2/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: /^Price/ }));
    capture("coaching-edits", container, { width: 1100, height: 2000 });
  });
});
