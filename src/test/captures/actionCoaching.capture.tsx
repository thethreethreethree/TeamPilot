// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/**
 * Action mode's call view after the team's Action Mode Edits (2026-12-19): the Coaching tab leads
 * with the rubric sections, Delivery open, the score and skill bars kept in a closed row; and the
 * Meeting Debrief card starts minimized with its button at the top right.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => false,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { MacroCallView } from "@/components/remote-sales/MacroCallView";
import { MeetingDebrief } from "@/components/remote-sales/MeetingDebrief";

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

describe("capture", () => {
  it("action coaching tab and minimized debrief", async () => {
    stubBrowserApis();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("/pipeline-link")) return ok({ remote: true, live: false, isOwner: true, label: null, prospect: null, options: [] });
      if (url.includes("/brief")) return ok({ available: true, brief: { id: "b1", keyPoints: [{ text: "Needs it live before March", seq: 2 }], nextSteps: [], nextMeeting: null }, review: null, prospect: null, label: null, isOwner: true });
      if (url.includes("pitch-score"))
        return ok({ pitch: { id: "p1", base: 31, bonus: 0, total: 31, deliveryScaled: false,
          sectionPoints: [
            { id: "introduction", label: "Introduction", points: 0, maxPoints: 12 },
            { id: "discovery", label: "Discovery", points: 0, maxPoints: 20 },
            { id: "delivery", label: "Delivery", points: 31, maxPoints: 35 },
          ],
          elements: [
            { elementId: "intro.reasonForCall", label: "Reason for the call", section: "introduction", grade: "missed", points: 0, maxPoints: 3, timestampS: null, evidence: "No reason stated." },
            { elementId: "deliv.objectionHandling", label: "Objection handling", section: "delivery", grade: "partial", points: 4, maxPoints: 8, timestampS: 440, evidence: "Acknowledged the price, did not answer it." },
            { elementId: "deliv.talkListen", label: "Talk/listen", section: "delivery", grade: "hit", points: 7, maxPoints: 7, timestampS: null, evidence: "Even split." },
            { elementId: "deliv.tone", label: "Tone", section: "delivery", grade: "hit", points: 7, maxPoints: 7, timestampS: null, evidence: "Calm throughout." },
          ] } });
      if (url.includes("/review?")) return ok({ review: null });
      return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
    }));
    const { container } = render(
      <div className="p-4 space-y-4">
        <MeetingDebrief sessionId="s1" />
        <MacroCallView sessionId="s1" onFullView={() => {}} onSeek={() => {}} />
      </div>,
    );
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    await screen.findByRole("region", { name: "Base by section" });
    capture("action-coaching", container, { width: 390, height: 1300 });
  });
});
