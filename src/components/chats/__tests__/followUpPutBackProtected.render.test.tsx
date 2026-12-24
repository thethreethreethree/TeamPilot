// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";
import { trackTyping, hasUnsentTyping } from "@/lib/ui/unsentTyping";

/**
 * A follow-up question the Coach did not answer comes back into the box (founder 2026-12-24). The box was emptied as
 * the question left; an empty box also let a sign-in that ended take the page away with it.
 */
const PH = "Ask me anything about this draft…";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const analysis = {
  response: {
    classification: "needs_work",
    needsImprovement: true,
    improvement: {
      suggestedRevision: "Could we move the launch to Friday?",
      principleCited: { name: "Ask, don't tell", book: "A book", sectionRef: "1" },
      whyContext: "Context.",
      whySentence: "Why.",
    },
    conversationStarters: ["Why Friday?"],
  },
};



// Cross-exam round 21: the comment on FollowUpInput says the question goes back into the box because "an empty box also
// let a sign-in that ended take the page with it". The record SessionWatch and VersionWatcher read (unsentTyping) only
// counts a box that got an input event, so a tapped suggested question put back after a failure is on screen and in
// the box, but the page still leaves (or reloads for an update) and takes it.
describe("a question put back in the box is protected like a typed one", () => {
  it("a tapped suggestion the Coach could not answer holds a sign-in redirect / update reload", async () => {
    const stop = trackTyping();
    try {
      vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis), { status: 200 }) : new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }))));
      const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
      const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
      rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
      await settle();
      fireEvent.click(await screen.findByRole("button", { name: "Why Friday?" }));
      await settle();
      expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Why Friday?");
      expect(hasUnsentTyping()).toBe(true);
    } finally {
      stop();
    }
  });

  it("a typed question kept across a re-analysis (the box is a new element) still holds the page", async () => {
    const stop = trackTyping();
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(analysis), { status: 200 })));
      const props = { contextType: "chat_message" as const, contextPayload: {} };
      const { rerender } = render(<CoachPanelV5 {...props} draft="Move the launch." askCoachToken={0} />);
      rerender(<CoachPanelV5 {...props} draft="Move the launch." askCoachToken={1} />);
      await settle();
      const box = (await screen.findByPlaceholderText(PH)) as HTMLInputElement;
      box.focus();
      fireEvent.input(box, { target: { value: "Is Friday too late?" } });
      fireEvent.change(box, { target: { value: "Is Friday too late?" } });
      // The writer edits the chat draft (the panel resets) and asks the Coach again.
      rerender(<CoachPanelV5 {...props} draft="Move the launch to Friday." askCoachToken={1} />);
      rerender(<CoachPanelV5 {...props} draft="Move the launch to Friday." askCoachToken={2} />);
      await settle();
      expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Is Friday too late?");
      expect(hasUnsentTyping()).toBe(true);
    } finally {
      stop();
    }
  });
});
