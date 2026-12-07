// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { clipDownloadPath, downloadClip } from "../downloadClipClient";

/** The browser side of clip download (F9.13): saves under the server's name, or returns the server's reason. */
afterEach(() => vi.unstubAllGlobals());

describe("downloadClip", () => {
  it("builds the route path with whole milliseconds", () => {
    expect(clipDownloadPath("a b", 1000.4, 2999.6)).toBe("/api/coach/remote/a%20b/download?kind=clip&start=1000&end=3000");
  });
  it("saves the MP3 under the server's file name and returns null", async () => {
    const clicked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, headers: new Headers({ "content-disposition": 'attachment; filename="Acme-clip-0m01s-0m03s.mp3"' }), blob: async () => new Blob(["x"]) })));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    expect(await downloadClip("s1", 1000, 3000)).toBeNull();
    expect(clicked).toEqual(["Acme-clip-0m01s-0m03s.mp3"]);
    spy.mockRestore();
  });
  it("a refusal returns the server's sentence; a dead network says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Managers only." }) })));
    expect(await downloadClip("s1", 0, 2000)).toBe("Managers only.");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => { throw new Error("not json"); } })));
    expect(await downloadClip("s1", 0, 2000)).toBe("Couldn't download the clip.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await downloadClip("s1", 0, 2000)).toBe("Couldn't reach the server.");
  });
});
