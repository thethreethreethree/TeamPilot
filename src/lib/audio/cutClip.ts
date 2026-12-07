import "server-only";
import * as childProcess from "node:child_process";
import { accessSync, chmodSync, constants, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

/**
 * Runs the bundled ffmpeg (@ffmpeg-installer/<platform>-<arch>, an ordinary npm package: no download at install) to cut
 * one clip, collecting stdout. Used only by the clip download (clipDownload.ts holds the arguments and rules).
 *
 * The binary is found by path rather than through the installer's index, so Next's bundler never has to understand it;
 * next.config.ts traces the linux-x64 package into the download route's function. Some npm versions skip the package's
 * "chmod u+x" install script, so a binary that isn't executable is copied to the temp folder and made executable there.
 *
 * Bounded: a time limit (the process is killed and the cut fails) and a size limit on the output. Throws on any
 * failure with a message for the server log; the route turns that into a sentence for the person.
 */
export const CUT_TIMEOUT_MS = 50_000;

/**
 * spawn, looked up rather than called by name. Next's file tracer sees spawn(<non-literal program>) as "could run any
 * file" and copied the whole repository into the route: 19,630 files on 2026-12-07's build, 149 without it
 * (a turbopackIgnore comment on the argument did not stop it). The one binary the function runs is listed in
 * next.config.ts instead. Checked by the build-trace test in __tests__/cutClipTrace.test.ts.
 */
const launch = Reflect.get(childProcess, "spawn") as typeof childProcess.spawn;
export const CUT_MAX_BYTES = 20 * 1024 * 1024;

export function ffmpegPath(): string {
  const exe = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const bundled = join(process.cwd(), "node_modules", "@ffmpeg-installer", `${process.platform}-${process.arch}`, exe);
  if (!existsSync(bundled)) throw new Error(`ffmpeg not bundled for ${process.platform}-${process.arch}`);
  try {
    accessSync(bundled, constants.X_OK);
    return bundled;
  } catch {
    const copy = join(tmpdir(), `elostate-${exe}`);
    if (!existsSync(copy)) copyFileSync(bundled, copy);
    chmodSync(copy, 0o755);
    return copy;
  }
}

export function cutClip(args: string[], opts: { timeoutMs?: number; maxBytes?: number; bin?: string } = {}): Promise<Buffer> {
  const timeoutMs = opts.timeoutMs ?? CUT_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? CUT_MAX_BYTES;
  return new Promise((resolve, reject) => {
    let bin: string;
    try {
      bin = opts.bin ?? ffmpegPath();
    } catch (e) {
      reject(e);
      return;
    }
    const p = launch(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let size = 0;
    let err = "";
    let failed: string | null = null;
    const stop = (why: string) => {
      if (failed) return;
      failed = why;
      p.kill("SIGKILL");
    };
    const timer = setTimeout(() => stop(`timed out after ${timeoutMs} ms`), timeoutMs);
    p.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) stop(`output over ${maxBytes} bytes`);
      else out.push(c);
    });
    p.stderr.on("data", (c: Buffer) => {
      if (err.length < 2000) err += c.toString();
    });
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`ffmpeg did not start: ${e.message}`));
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (failed) return reject(new Error(`ffmpeg stopped: ${failed}`));
      if (code !== 0) return reject(new Error(`ffmpeg exited ${code}: ${err.trim().slice(0, 300)}`));
      if (size === 0) return reject(new Error("ffmpeg wrote no audio"));
      resolve(Buffer.concat(out));
    });
  });
}
