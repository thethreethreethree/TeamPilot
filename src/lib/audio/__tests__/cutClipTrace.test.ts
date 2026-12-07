import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * The clip cutter's Vercel packaging (Gong F9.13), pinned from 2026-12-07's builds:
 *  - spawn called by name with a non-literal program made Next's tracer copy the whole repository (19,630 files) into
 *    the download route; looked up via Reflect.get, the route traces 149;
 *  - the route's include key must be a glob that matches "/api/coach/remote/[id]/download" ("[id]" itself is a
 *    character class and matched nothing), and it must name the linux-x64 binary Vercel runs.
 * A build can't run in a unit test, so these pin the two source facts the build result rests on.
 */
const root = process.cwd();
const src = readFileSync(join(root, "src/lib/audio/cutClip.ts"), "utf8");
const config = readFileSync(join(root, "next.config.ts"), "utf8");

describe("clip cutter packaging", () => {
  it("never calls spawn by name (the tracer would pull in the whole repository)", () => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/\bspawn\s*\(/);
    expect(code).toMatch(/Reflect\.get\(childProcess, "spawn"\)/);
  });
  it("includes the linux-x64 ffmpeg in the download route by a glob that matches its [id] segment", () => {
    expect(config).toContain(`"/api/coach/remote/*/download": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"]`);
    expect(existsSync(join(root, "src/app/api/coach/remote/[id]/download/route.ts"))).toBe(true);
  });
  it("the lockfile carries the linux-x64 package Vercel installs", () => {
    expect(readFileSync(join(root, "package-lock.json"), "utf8")).toContain(`"node_modules/@ffmpeg-installer/linux-x64"`);
  });
});
