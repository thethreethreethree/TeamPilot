// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { downloadFile } from "../downloadFile";

/** Review 2026-12-15: a refused download must come back as a sentence, not navigate the tab to a raw error page. */
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("downloadFile", () => {
  it("hands a file to the browser under the server's name", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("a,b\n1,2", { status: 200, headers: { "content-disposition": 'attachment; filename="calls-2026-12-15.csv"' } })));
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    expect(await downloadFile("/api/x", "fallback.csv")).toBeNull();
    expect(clicked).toEqual(["calls-2026-12-15.csv"]);
  });
  it("a refusal returns the route's own sentence and saves nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Managers only." }), { status: 403 })));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    expect(await downloadFile("/api/x", "f.csv")).toBe("Managers only.");
    expect(click).not.toHaveBeenCalled();
  });
  it("a refusal without a sentence uses the caller's words; a dropped connection says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    expect(await downloadFile("/api/x", "f.csv", "Couldn't export the results.")).toBe("Couldn't export the results.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await downloadFile("/api/x", "f.csv")).toBe("Couldn't reach the server.");
  });
});
