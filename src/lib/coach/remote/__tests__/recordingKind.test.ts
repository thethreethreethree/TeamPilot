import { describe, it, expect } from "vitest";
import { isVideoRecording, plainlyAudio, recordingExt } from "../recordingKind";

/** C-CI-04: which stored recordings play as video. */
describe("recordingKind", () => {
  it("reads the extension of a path or a signed URL", () => {
    expect(recordingExt("co1/2026/12/abc.MP4")).toBe("mp4");
    expect(recordingExt("https://x.test/a/b/call.mov?token=1.2#t")).toBe("mov");
    expect(recordingExt("co1/2026/12/abc")).toBe("");
  });
  it("a video content type is video; an audio content type is audio even with a .mp4 or .webm name", () => {
    expect(isVideoRecording({ path: "co1/a.mp4", contentType: "video/mp4" })).toBe(true);
    expect(isVideoRecording({ path: "co1/a.webm", contentType: "Video/WebM" })).toBe(true);
    expect(isVideoRecording({ path: "co1/a.mp4", contentType: "audio/mp4" })).toBe(false);
    expect(isVideoRecording({ path: "co1/a.webm", contentType: "audio/webm" })).toBe(false);
  });
  it("a name that can only be audio is audio whatever the type says; with no type, only a video-only name is video", () => {
    expect(plainlyAudio("co1/a.mp3")).toBe(true);
    expect(isVideoRecording({ path: "co1/a.mp3", contentType: "video/mp4" })).toBe(false);
    expect(isVideoRecording({ path: "https://x.test/call.mov", contentType: null })).toBe(true);
    expect(isVideoRecording({ path: "https://x.test/call.mp4", contentType: null })).toBe(false);
    expect(isVideoRecording({ path: "https://x.test/call.webm", contentType: undefined })).toBe(false);
  });
});
