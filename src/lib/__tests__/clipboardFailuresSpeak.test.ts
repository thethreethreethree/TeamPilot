import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A BLOCKED COPY SAYS SO (2026-12-15).
 *
 * Browsers refuse clipboard writes on a denied permission or an unfocused tab. Three copy buttons (the extension
 * token, the Add agent invitation link, the team passwords) swallowed that refusal, so the user pasted whatever was on
 * their clipboard before — into the extension, or into a message to a new rep. Every clipboard write's failure path
 * must now show something: an error line, a toast, or a failed state.
 */
const SPEAKS = /set(Err|Error|Msg|CopyFailed|Card)\b|toast\.|error:/;

export function silentCopies(source: string): number[] {
  const out: number[] = [];
  const re = /clipboard\.writeText\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    // The failure path is the first catch or rejection handler after the call, within the same handler.
    const after = source.slice(m.index, m.index + 700);
    const fail = after.match(/catch\s*(\([^)]*\))?\s*\{([\s\S]*?)\n?\s*\}|\.catch\(([\s\S]*?)\)\)|,\s*\n?\s*(?:\/\/[^\n]*\n\s*)*\(\)\s*=>\s*([^\n]*)/);
    const body = fail ? (fail[2] ?? fail[3] ?? fail[4] ?? "") : "";
    if (!SPEAKS.test(body)) out.push(source.slice(0, m.index).split("\n").length);
  }
  return out;
}

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("a blocked copy is never silent", () => {
  it("the check catches a swallowed failure and passes one that speaks", () => {
    expect(silentCopies(`try { await navigator.clipboard.writeText(t); setCopied(true); } catch { /* blocked */ }`)).toEqual([1]);
    expect(silentCopies(`try { await navigator.clipboard.writeText(t); setCopied(true); } catch { setCopied(false); }`)).toEqual([1]);
    expect(silentCopies(`try { await navigator.clipboard.writeText(t); } catch { setError("Couldn't copy"); }`)).toEqual([]);
    expect(silentCopies(`void navigator.clipboard.writeText(t).catch(() => setMsg("Couldn't copy"));`)).toEqual([]);
    expect(silentCopies(`void navigator.clipboard.writeText(t).then(\n () => ok(),\n () => toast.error("Couldn't copy"),\n);`)).toEqual([]);
  });

  it("every clipboard write under src shows its failure", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      for (const line of silentCopies(readFileSync(f, "utf8"))) offenders.push(`${relative(process.cwd(), f)}:${line}`);
    }
    expect(offenders).toEqual([]);
  });
});
