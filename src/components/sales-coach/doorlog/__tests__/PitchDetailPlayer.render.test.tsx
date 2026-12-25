// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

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

  it("Try again fetches a fresh link in place and the player comes back, without the page reloading", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => detail("https://signed.example/old") })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => detail("https://signed.example/new") });
    vi.stubGlobal("fetch", f);
    const { container } = render(<PitchDetail pitchId="p1" />);
    await screen.findByRole("button", { name: "Play from 0:01" });
    fireEvent.error(container.querySelector("audio")!);
    await screen.findByText(/won.t play in this browser/i);
    expect(screen.queryByText(/reload the page/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://signed.example/new"));
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[1]?.[0]).toBe("/api/coach/sales-session/report-card/p1");
    expect(screen.getByText("Got fiber?")).toBeTruthy();
    expect(screen.queryByText(/won.t play in this browser/i)).toBeNull();
  });

  it("a fresh-link read that fails keeps the message and says it still did not load", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => detail("https://signed.example/old") })
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    vi.stubGlobal("fetch", f);
    const { container } = render(<PitchDetail pitchId="p1" />);
    await screen.findByRole("button", { name: "Play from 0:01" });
    fireEvent.error(container.querySelector("audio")!);
    await screen.findByText(/won.t play in this browser/i);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(/still did not load/i)).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.getByText("Got fiber?")).toBeTruthy();
  });
});
