import { describe, it, expect, vi, beforeAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

/**
 * The clip cutter with the REAL bundled ffmpeg (Gong F9.13). Synthetic audio only: ffmpeg makes a 30-second tone in the
 * two formats calls are stored in (browser webm/opus, phone m4a/aac), and the cut must be an MP3 of the clip's length.
 * Runs wherever the platform's @ffmpeg-installer package is installed (macOS here, linux-x64 on CI and Vercel).
 */
vi.mock("server-only", () => ({}));
import { cutClip, ffmpegPath } from "../cutClip";
import { ffmpegArgs } from "@/lib/coach/remote/clipDownload";

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "clip-"));
  const bin = ffmpegPath();
  execFileSync(bin, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=30", "-c:a", "libopus", join(dir, "a.webm")]);
  execFileSync(bin, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=30", "-c:a", "aac", join(dir, "a.m4a")]);
});

/** Seconds of audio in an MP3, by decoding it (ffmpeg's own progress report on stderr). */
function seconds(mp3: Buffer): number {
  const f = join(dir, `o${Math.random()}.mp3`);
  writeFileSync(f, mp3);
  const r = spawnSync(ffmpegPath(), ["-hide_banner", "-i", f, "-f", "null", "-"], { encoding: "utf8" });
  const all = [...String(r.stderr).matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  const last = all.at(-1);
  return last ? Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]) : -1;
}

describe("cutClip (real ffmpeg)", () => {
  it.each(["a.webm", "a.m4a"])("cuts %s to an MP3 of the clip's length", async (f) => {
    const mp3 = await cutClip(ffmpegArgs(join(dir, f), { startMs: 5000, endMs: 12_500 }));
    // Audio frames from the first byte: an MPEG frame sync, no tag.
    expect([mp3[0], mp3[1]! & 0xe0]).toEqual([0xff, 0xe0]);
    expect(Math.abs(seconds(mp3) - 7.5)).toBeLessThan(0.3);
  }, 30_000);
  it("an input that isn't there fails, never an empty clip", async () => {
    await expect(cutClip(ffmpegArgs(join(dir, "missing.webm"), { startMs: 0, endMs: 2000 }))).rejects.toThrow(/exited/);
  });
  it("a cut past the end of the recording fails (no audio)", async () => {
    await expect(cutClip(ffmpegArgs(join(dir, "a.webm"), { startMs: 60_000, endMs: 65_000 }))).rejects.toThrow(/no audio/);
  });
  it("is bounded: over the size limit or the time limit it stops and fails", async () => {
    await expect(cutClip(ffmpegArgs(join(dir, "a.webm"), { startMs: 0, endMs: 20_000 }), { maxBytes: 1000 })).rejects.toThrow(/over 1000 bytes/);
    await expect(cutClip(ffmpegArgs(join(dir, "a.webm"), { startMs: 0, endMs: 20_000 }), { timeoutMs: 1 })).rejects.toThrow(/timed out/);
  });
  it("a binary that can't start fails", async () => {
    await expect(cutClip(["-version"], { bin: join(dir, "nope") })).rejects.toThrow(/did not start/);
  });
});
