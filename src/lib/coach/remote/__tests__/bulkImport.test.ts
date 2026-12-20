import { describe, it, expect } from "vitest";
import {
  IMPORT_MAX_BACKDATE_DAYS,
  importMimeType,
  importStartedAt,
  importTitle,
  isImportableRecording,
} from "@/lib/coach/remote/bulkImport";
import { MAX_BACKDATE_MS, sessionStartedAt } from "@/lib/coach/v5/sessionStartedAt";

const NOW = new Date("2026-12-20T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

describe("importTitle", () => {
  it("drops the extension and turns underscores into spaces", () => {
    expect(importTitle("Acme_follow_up call.m4a")).toBe("Acme follow up call");
  });
  it("falls back when the name is only an extension", () => {
    expect(importTitle(".mp3")).toBe("Imported call");
  });
  it("keeps to the 200 characters the server takes", () => {
    expect(importTitle(`${"a".repeat(260)}.wav`).length).toBe(200);
  });
});

describe("importStartedAt", () => {
  it("uses the file's time inside the window", () => {
    const t = NOW.getTime() - 10 * DAY;
    expect(importStartedAt(t, NOW)).toEqual({ at: new Date(t).toISOString(), tooOld: false });
  });
  it("dates an older file today and says why", () => {
    expect(importStartedAt(NOW.getTime() - 91 * DAY, NOW)).toEqual({ at: null, tooOld: true });
  });
  it("refuses a time ahead of the clock or unknown, without calling it old", () => {
    expect(importStartedAt(NOW.getTime() + DAY, NOW)).toEqual({ at: null, tooOld: false });
    expect(importStartedAt(undefined, NOW)).toEqual({ at: null, tooOld: false });
    expect(importStartedAt(0, NOW)).toEqual({ at: null, tooOld: false });
  });
  it("mirrors the server's backdate limit, so every date offered is one the server keeps", () => {
    expect(IMPORT_MAX_BACKDATE_DAYS * DAY).toBe(MAX_BACKDATE_MS);
    const inside = importStartedAt(NOW.getTime() - (IMPORT_MAX_BACKDATE_DAYS * DAY - 60_000), NOW).at;
    expect(inside).not.toBeNull();
    expect(sessionStartedAt(inside, NOW)).toBe(inside);
    const outsideMs = NOW.getTime() - (IMPORT_MAX_BACKDATE_DAYS * DAY + 60_000);
    expect(importStartedAt(outsideMs, NOW).at).toBeNull();
    expect(sessionStartedAt(new Date(outsideMs).toISOString(), NOW)).toBeNull();
  });
});

describe("isImportableRecording and importMimeType", () => {
  it("takes audio and video by type, and refuses other types", () => {
    expect(isImportableRecording({ name: "a.mp3", type: "audio/mpeg" })).toBe(true);
    expect(isImportableRecording({ name: "a.mp4", type: "video/mp4" })).toBe(true);
    expect(isImportableRecording({ name: "notes.pdf", type: "application/pdf" })).toBe(false);
  });
  it("judges by extension when the picker gave no type", () => {
    expect(isImportableRecording({ name: "memo.m4a", type: "" })).toBe(true);
    expect(isImportableRecording({ name: "memo.caf", type: "" })).toBe(true);
    expect(isImportableRecording({ name: "run.exe", type: "" })).toBe(false);
    expect(importMimeType({ name: "memo.m4a", type: "" })).toBe("audio/mp4");
    expect(importMimeType({ name: "x.unknown", type: "" })).toBe("audio/webm");
    expect(importMimeType({ name: "x.mp3", type: "audio/mpeg" })).toBe("audio/mpeg");
  });
});
