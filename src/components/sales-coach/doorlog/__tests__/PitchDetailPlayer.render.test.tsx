// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

/**
 * Door player (2026-12-06). Allowed: a recording → a player, and each transcript time is a "Play from" button.
 * Refused: a recording the browser can't play (WebM on an older iPhone, an expired link) → a plain message, and the
 * times stop being buttons — never a player or buttons that silently do nothing. No recording → no player at all.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { PitchDetail } from "../PitchDetail";

const detail = (audioUrl: string | null) => ({
  id: "p1", name: "Blue door", status: "complete", error: null, recordedAt: "2026-12-06T10:00:00Z", outcome: "sold",
  transcript: "Hi. Got fiber?", audioUrl, fieldStats: null, conversation: null, analysis: null,
  lines: [{ startMs: 0, endMs: 900, text: "Hi." }, { startMs: 1_000, endMs: 2_000, text: "Got fiber?" }],
});

function serve(body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(cleanup);

describe("door pitch player", () => {
  it("allowed: a recording plays, and transcript times jump to their line", async () => {
    serve(detail("https://signed.example/rec"));
    const { container } = render(<PitchDetail pitchId="p1" />);
    expect(await screen.findByRole("button", { name: "Play from 0:01" })).toBeTruthy();
    expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://signed.example/rec");
  });

  it("refused: a recording this browser can't play says so, and the times stop being buttons", async () => {
    serve(detail("https://signed.example/rec.webm"));
    const { container } = render(<PitchDetail pitchId="p1" />);
    await screen.findByRole("button", { name: "Play from 0:01" });
    fireEvent.error(container.querySelector("audio")!);
    expect(await screen.findByText(/won.t play in this browser/i)).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("button", { name: /Play from/ })).toBeNull();
  });

  it("no recording → no player and no play buttons", async () => {
    serve(detail(null));
    const { container } = render(<PitchDetail pitchId="p1" />);
    await screen.findByText("Got fiber?");
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("button", { name: /Play from/ })).toBeNull();
  });
});
