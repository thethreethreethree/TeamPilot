// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";

/**
 * Cross-exam round 68: the door recorder gives its update hold back at Stop, while the pitch's audio is still only in
 * the page (naming, then the save). The page holds the update from Stop until the save settles, and gives it back when
 * the recording is dropped.
 */
const rec = vi.hoisted(() => ({
  result: null as null | Record<string, unknown>,
  gate: null as null | Promise<void>,
}));
const FULL = { blob: new Blob(["x"]), durationMs: 60_000, chunksUploaded: 4, seq0Uploaded: true, diag: { capturedBytes: 50_000 } };
vi.mock("../useDoorRecorder", () => ({
  useDoorRecorder: () => ({
    armed: true,
    recording: false,
    level: 0,
    elapsedMs: 0,
    arm: vi.fn(async () => true),
    start: vi.fn(async () => true),
    stop: vi.fn(async () => {
      if (rec.gate) await rec.gate;
      return rec.result ?? FULL;
    }),
  }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { refreshSession: vi.fn(async () => ({ data: { session: {} }, error: null })) },
    storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) },
  }),
}));

import { DoorLog } from "../DoorLog";
import { recordingHolds } from "@/lib/recordingHold";

const KPI = { doorsKnocked: 0, sold: 0, goBacks: 0, notInterested: 0 };
let finishPitch: (() => void) | null = null;

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { kind?: string };
      if (init?.method === "POST" && body.kind === "pitch") {
        await new Promise<void>((r) => (finishPitch = r));
        return { ok: true, status: 200, json: async () => ({ knockId: "k1", pitchId: "p1" }) };
      }
      if (init?.method === "POST") return { ok: true, status: 200, json: async () => ({ knockId: "k1" }) };
      return { ok: true, status: 200, json: async () => KPI };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  finishPitch = null;
  rec.result = null;
  rec.gate = null;
});

async function toOutcome() {
  render(<DoorLog />);
  await waitFor(() => expect(screen.getByText("Record Pitch")).toBeTruthy());
  fireEvent.click(screen.getByText("Record Pitch"));
  await waitFor(() => expect(screen.getByText("Stop")).toBeTruthy());
  fireEvent.click(screen.getByText("Stop"));
  await waitFor(() => expect(screen.getByText("How did it go?")).toBeTruthy());
}

describe("DoorLog holds the update from Stop until the pitch's save settles", () => {
  it("held while naming and while the save is in flight; given back once it lands", async () => {
    serve();
    await toOutcome();
    expect(recordingHolds()).toBe(1);
    fireEvent.click(screen.getByText("Sold"));
    await waitFor(() => expect(screen.getByText(/Save & Next Door/i)).toBeTruthy());
    expect(recordingHolds()).toBe(1);
    fireEvent.click(screen.getByText(/Save & Next Door/i));
    await waitFor(() => expect(finishPitch).not.toBeNull());
    expect(recordingHolds()).toBe(1); // the screen moved on; the save has not landed
    await act(async () => finishPitch!());
    await waitFor(() => expect(recordingHolds()).toBe(0));
  });

  it("a recording dropped for Not Home gives the hold back", async () => {
    serve();
    await toOutcome();
    expect(recordingHolds()).toBe(1);
    fireEvent.click(screen.getByText(/Not Home/i));
    await waitFor(() => expect(recordingHolds()).toBe(0));
  });

  it("leaving the page gives the hold back", async () => {
    serve();
    await toOutcome();
    expect(recordingHolds()).toBe(1);
    cleanup();
    expect(recordingHolds()).toBe(0);
  });
});

describe("cross-exam round 69: the other ways the Stop hold ends", () => {
  it("a recording with no audio logs the door and gives the hold back", async () => {
    serve();
    rec.result = { blob: null, durationMs: 60_000, chunksUploaded: 0, seq0Uploaded: false, diag: { capturedBytes: 0 } };
    await toOutcome();
    expect(recordingHolds()).toBe(1);
    fireEvent.click(screen.getByText("Sold"));
    await waitFor(() => expect(recordingHolds()).toBe(0));
  });

  it("Stop pressed twice holds the update once, not twice", async () => {
    serve();
    let open: () => void = () => undefined;
    rec.gate = new Promise<void>((r) => (open = r));
    render(<DoorLog />);
    await waitFor(() => expect(screen.getByText("Record Pitch")).toBeTruthy());
    fireEvent.click(screen.getByText("Record Pitch"));
    await waitFor(() => expect(screen.getByText("Stop")).toBeTruthy());
    fireEvent.click(screen.getByText("Stop"));
    fireEvent.click(screen.getByText("Stop"));
    await act(async () => open());
    await waitFor(() => expect(screen.getByText("How did it go?")).toBeTruthy());
    expect(recordingHolds()).toBe(1);
    cleanup();
    expect(recordingHolds()).toBe(0);
  });
});
