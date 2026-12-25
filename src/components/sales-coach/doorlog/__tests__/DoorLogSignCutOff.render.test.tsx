// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/**
 * A sign answer cut off mid-body (2026-12-24). Before, the pitch save threw before its knock fallback, so the sale was
 * never logged and nothing was said: the rep had already gone back to the next door. Pinned: the outcome is still
 * logged as a knock and the honest "recording couldn't be saved" note shows.
 */

// Recorder: a real recording, but NO chunks reached storage (chunk endpoint unavailable) → the fallback path.
vi.mock("../useDoorRecorder", () => ({
  useDoorRecorder: () => ({
    armed: true,
    recording: false,
    level: 0,
    elapsedMs: 0,
    arm: vi.fn(async () => true),
    start: vi.fn(async () => true),
    stop: vi.fn(async () => ({ blob: new Blob([new Uint8Array(2048)]), durationMs: 60_000, chunksUploaded: 0 })),
  }),
}));
// Storage upload FAILS (weak signal) → the single-blob fallback can't save the audio.
const uploads = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { refreshSession: vi.fn(async () => ({ data: { session: {} }, error: null })) },
    storage: { from: () => ({ uploadToSignedUrl: uploads }) },
  }),
}));

import { DoorLog } from "../DoorLog";

const KPI = { doorsKnocked: 0, sold: 0, goBacks: 0, notInterested: 0 };
type Post = { body: Record<string, unknown> };
function mockFetch(posts: Post[], sign: () => unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body ?? "{}");
        posts.push({ body });
        if (body.kind === "sign") return sign();
        return { ok: true, status: 200, json: async () => ({ knockId: "k1" }) };
      }
      return { ok: true, status: 200, json: async () => KPI };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  uploads.mockClear();
});

async function recordAndSave() {
  render(<DoorLog />);
  await waitFor(() => expect(screen.getByText("Record Pitch")).toBeTruthy());
  fireEvent.click(screen.getByText("Record Pitch"));
  await waitFor(() => expect(screen.getByText("Stop")).toBeTruthy());
  fireEvent.click(screen.getByText("Stop"));
  await waitFor(() => expect(screen.getByText("How did it go?")).toBeTruthy());
  fireEvent.click(screen.getByText("Sold"));
  await waitFor(() => expect(screen.getByText(/Save & Next Door/i)).toBeTruthy());
  fireEvent.click(screen.getByText(/Save & Next Door/i));
}

describe("DoorLog — a sign answer that is cut off or empty still logs the sale", () => {
  it.each([
    ["cut off", () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } })],
    ["missing its fields", () => ({ ok: true, status: 200, json: async () => ({}) })],
  ])("sign answer %s: the outcome is logged as a knock, with the recording note", async (_l, sign) => {
    const posts: Post[] = [];
    mockFetch(posts, sign);
    await recordAndSave();
    await waitFor(() => expect(posts.some((p) => p.body.kind === "knock")).toBe(true));
    expect(posts.find((p) => p.body.kind === "knock")!.body).toMatchObject({ kind: "knock", outcome: "sold" });
    expect(posts.some((p) => p.body.kind === "pitch")).toBe(false);
    expect(await screen.findByText(/recording couldn't be saved/i)).toBeTruthy();
    // No upload is tried without a place to put it.
    expect(uploads).not.toHaveBeenCalled();
  });
});
