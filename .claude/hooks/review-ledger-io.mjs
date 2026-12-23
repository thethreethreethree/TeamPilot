// review-ledger-io.mjs — the one way the review hooks read and change .claude/review-ledger.json.
//
// Two agents launched in one message fire two PostToolUse hooks at the same moment. Each read the ledger, added its
// entry and wrote the file back, so one entry was lost and, once, the two writes interleaved into a file that no
// longer parsed (2026-12-24). Every change now runs under a lock (an exclusive mkdir, which is atomic), and the new
// file is written aside and renamed into place, so a reader never sees half a file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Anchored to the repo (this file lives in <repo>/.claude/hooks), not to the working directory a hook happens to run in:
// a relative path would write a second, un-ignored ledger in a subfolder (cross-examination round 2, 2026-12-24).
export const LEDGER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "review-ledger.json");
const LOCK = LEDGER + ".lock";

const empty = () => ({ launches: [], finished: [], pushes: [], seen: [] });

export function readLedger() {
  try {
    const j = JSON.parse(fs.readFileSync(LEDGER, "utf8"));
    return { launches: j.launches ?? [], finished: j.finished ?? [], pushes: j.pushes ?? [], seen: j.seen ?? [] };
  } catch {
    return empty();
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Run `change(ledger)` under the lock and save what it returns (or the mutated ledger). Gives up after ~3 s. */
export function updateLedger(change) {
  let held = false;
  for (let i = 0; i < 60 && !held; i++) {
    try {
      fs.mkdirSync(LOCK);
      held = true;
    } catch {
      // A lock left by a hook that died is cleared after 10 s.
      try {
        if (Date.now() - fs.statSync(LOCK).mtimeMs > 10_000) fs.rmdirSync(LOCK);
      } catch {
        /* someone else cleared it */
      }
      sleep(50);
    }
  }
  if (!held) return false;
  try {
    const l = readLedger();
    const out = change(l) ?? l;
    // A short ledger, not a second codebase (anti-fault rule 2).
    for (const k of ["launches", "finished", "pushes", "seen"]) out[k] = (out[k] ?? []).slice(-200);
    const tmp = `${LEDGER}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + "\n");
    fs.renameSync(tmp, LEDGER);
    return true;
  } finally {
    try {
      fs.rmdirSync(LOCK);
    } catch {
      /* already gone */
    }
  }
}
