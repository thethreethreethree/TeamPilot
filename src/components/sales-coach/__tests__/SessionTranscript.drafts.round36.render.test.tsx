// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Supervisor round 36: opening Comment on another line, or Cancel and then Comment, emptied the box and lost a comment
 * being typed. Each line now keeps its own words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => true,
  useCurrentUserRole: () => "member",
  isCompanyAdminRole: () => false,
}));
import { SessionTranscript } from "../SessionTranscript";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const SEGS = [
  { speaker: "agent", text: "anything else you need", seq: 1, spoken_at: "2026-12-15T10:00:05.000Z" },
  { speaker: "customer", text: "we need a Spanish menu", seq: 2, spoken_at: "2026-12-15T10:00:29.000Z" },
];
const open = async () => {
  vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("transcript-edit") ? json({ canEdit: false, edits: [] }) : json({ segments: SEGS }))));
  render(<SessionTranscript sessionId="s1" startedAt="2026-12-15T10:00:00.000Z" onSeek={() => {}} lineComments />);
  fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
  await screen.findByText("we need a Spanish menu");
};
const box = () => screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement;
const commentButtons = () => screen.getAllByRole("button", { name: "Comment on this line for the rep" });

describe("SessionTranscript keeps a comment being typed (round 36)", () => {
  it("Cancel and then Comment on the same line keeps the words", async () => {
    await open();
    fireEvent.click(commentButtons()[0]!);
    fireEvent.change(box(), { target: { value: "Ask what they watch" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(commentButtons()[0]!);
    expect(box().value).toBe("Ask what they watch");
  });

  it("Comment on another line and back keeps the first line's words", async () => {
    await open();
    fireEvent.click(commentButtons()[0]!);
    fireEvent.change(box(), { target: { value: "Ask what they watch" } });
    fireEvent.click(commentButtons()[0]!); // the other line's button (the open line has none)
    expect(screen.getByText(/lesson for the rep at 0:29/)).toBeTruthy();
    expect(box().value).toBe("");
    fireEvent.click(commentButtons()[0]!);
    expect(screen.getByText(/lesson for the rep at 0:05/)).toBeTruthy();
    expect(box().value).toBe("Ask what they watch");
  });
});
