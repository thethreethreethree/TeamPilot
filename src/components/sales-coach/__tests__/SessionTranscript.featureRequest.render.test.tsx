// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { SessionTranscript } from "../SessionTranscript";

/** C-CI-81 on screen: the bulb sits on customer lines only, files the rep's words, and a refusal is shown. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const SEGS = [
  { speaker: "agent", text: "anything else you need", seq: 1, spoken_at: null },
  { speaker: "customer", text: "we need a Spanish menu", seq: 2, spoken_at: null },
];

function stub(postStatus: number, posts: unknown[]) {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("feature-requests") && init?.method === "POST") {
      posts.push(JSON.parse(init.body!));
      return postStatus < 400 ? json({ ok: true }, postStatus) : json({ error: "Call not found." }, postStatus);
    }
    if (url.includes("transcript-edit")) return json({ canEdit: false, edits: [] });
    return json({ segments: SEGS });
  }));
}

describe("SessionTranscript feature requests", () => {
  it("files the rep's words from a customer line", async () => {
    const posts: unknown[] = [];
    stub(200, posts);
    render(<SessionTranscript sessionId="s1" featureRequests />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    expect(await screen.findByText("we need a Spanish menu")).toBeTruthy();
    const bulbs = screen.getAllByRole("button", { name: "Flag this line as a feature request" });
    expect(bulbs).toHaveLength(1);
    fireEvent.click(bulbs[0]!);
    fireEvent.change(screen.getByLabelText("Feature request"), { target: { value: "  Spanish menu " } });
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    expect(await screen.findByText(/listed on the Market page/)).toBeTruthy();
    expect(posts).toEqual([{ seq: 2, atMs: null, title: "Spanish menu" }]);
  });

  it("a refusal is shown, not swallowed", async () => {
    stub(404, []);
    render(<SessionTranscript sessionId="s1" featureRequests />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    await screen.findByText("we need a Spanish menu");
    fireEvent.click(screen.getByRole("button", { name: "Flag this line as a feature request" }));
    fireEvent.change(screen.getByLabelText("Feature request"), { target: { value: "Spanish menu" } });
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    expect(await screen.findByText("Call not found.")).toBeTruthy();
  });

  it("off by default: no bulb", async () => {
    stub(200, []);
    render(<SessionTranscript sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    await screen.findByText("we need a Spanish menu");
    expect(screen.queryByRole("button", { name: "Flag this line as a feature request" })).toBeNull();
  });
});
