import { describe, it, expect } from "vitest";
import { safeAudioType } from "../audioType";

/** Supervisor round 64: only an audio container type is stored or served for a call's chunk; anything else is audio/webm. */
describe("safeAudioType", () => {
  it.each([
    ["audio/webm", "audio/webm"],
    ["audio/webm;codecs=opus", "audio/webm;codecs=opus"],
    ['audio/webm; codecs="opus"', 'audio/webm; codecs="opus"'],
    ["audio/mp4", "audio/mp4"],
    ["audio/mp4;codecs=mp4a.40.2", "audio/mp4;codecs=mp4a.40.2"],
    ["AUDIO/OGG", "audio/ogg"],
    ["video/webm;codecs=vp8,opus", "audio/webm;codecs=opus"],
    ["video/webm;codecs=vp9", "audio/webm"],
    ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "audio/mp4;codecs=mp4a.40.2"],
    ["audio/aac", "audio/aac"],
    ["audio/mpeg", "audio/mpeg"],
    ["video/mp4", "audio/mp4"],
  ])("keeps %s as %s", (raw, out) => expect(safeAudioType(raw)).toBe(out));
  it.each([["image/svg+xml"], ["text/html"], ["text/html; charset=utf-8"], ["application/octet-stream"], ["video/mpeg"], ["video/aac"], ["audio/webm;codecs=<script>"], ["audio/webm\n<script>"], ["text/html;x=audio/webm"], ["xaudio/webm"], [""], [null], [undefined]])("turns %s into audio/webm", (raw) => {
    expect(safeAudioType(raw as string | null | undefined)).toBe("audio/webm");
  });
});
