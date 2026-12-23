#!/usr/bin/env node
// ============================================================================
// review-gate.mjs — no push without an independent inspection AND a cross-exam.
//
// Owner's standing instruction (2026-12-24): "the inspect, and audit and cross
// examine is part of the hook/build structure for this work environment/repo."
// A push to main deploys, so the push is where this binds.
//
// PreToolUse on Bash|Write|Edit|NotebookEdit:
//   1. A `git push` is refused unless, since the last push this gate allowed,
//      review-ledger.mjs has recorded a FINISHED build-supervisor review and a
//      FINISHED cross-examination (an agent whose description says
//      "cross-exam"). One review pair may cover a batch of commits pushed
//      together; it may not cover the next batch.
//   2. Nothing but the harness writes .claude/review-ledger.json: a Write/Edit
//      to it, or a Bash command that names it other than to read it, is refused.
//
// It never fails closed on its own errors (a broken gate must not wedge the
// repo) EXCEPT the push check itself, which is the point.
// ============================================================================
import { isPush } from "./push-detect.mjs";
import { execSync } from "node:child_process";
import { readLedger, updateLedger } from "./review-ledger-io.mjs";



function block(msg) {
  process.stderr.write(msg + "\n");
  process.exit(2);
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let p;
  try {
    p = JSON.parse(raw || "{}");
  } catch {
    process.exit(0);
  }
  const tool = p.tool_name;
  const input = p.tool_input ?? {};

  if ((tool === "Write" || tool === "Edit" || tool === "NotebookEdit") && String(input.file_path ?? input.notebook_path ?? "").endsWith("review-ledger.json")) {
    block("REVIEW GATE: .claude/review-ledger.json is written by the harness only (review-ledger.mjs). Run the review instead.");
  }
  if (tool !== "Bash") process.exit(0);
  const cmd = String(input.command ?? "");

  // Judge each command segment that names the ledger on its own, so a write elsewhere in the same
  // command line (sed -i on another file, a redirect to a log) is not mistaken for a ledger write.
  for (const seg of cmd.split(/\n|;|&&|\|\||\|/)) {
    if (!/review-ledger\.json/.test(seg)) continue;
    // A redirect counts only when it points AT the ledger (`2>/dev/null` after a read is fine).
    if (/>{1,2}\s*['"]?[^\s'"]*review-ledger\.json/.test(seg) || /(\btee\b|\bmv\b|\bcp\b|\brm\b|\bln\b|sed\s+-i|\btruncate\b|\btouch\b|writeFile|appendFile|unlink|rename|open\([^)]*['"][wa])/.test(seg)) {
      block("REVIEW GATE: the review ledger is written by the harness only. Read it if you need to; never write, move or delete it.");
    }
  }

  // Only a real `git push` command counts: words inside quoted text or a heredoc body (a commit message, a memory note,
  // an echo) are not a push, but the script of `bash -c '…'` or `eval '…'` is. See push-detect.mjs.
  if (!isPush(cmd)) process.exit(0);

  const l = readLedger();
  const lastPush = (l.pushes ?? []).at(-1)?.at ?? "";
  const since = (l.finished ?? []).filter((f) => f.at > lastPush);
  const sup = since.filter((f) => f.role === "supervisor");
  const cross = since.filter((f) => f.role === "cross-examiner");

  if (!sup.length || !cross.length) {
    const missing = [!sup.length && "a FINISHED build-supervisor inspection", !cross.length && 'a FINISHED cross-examination (an agent whose description contains "cross-exam")'].filter(Boolean).join(" and ");
    block(
      "REVIEW GATE (owner's standing rule, 2026-12-24): this push deploys, and it needs " + missing +
        " since the last push" + (lastPush ? ` (${lastPush})` : "") + ".\n" +
        "Launch the build-supervisor on what changed (say what changed and where it runs, not what you concluded), and a\n" +
        "second agent to cross-examine the change; fix what they find; then push. Their completion is recorded by the\n" +
        "harness in .claude/review-ledger.json — it cannot be written by hand.",
    );
  }

  let head = null;
  try {
    head = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    /* outside a repo: still allowed */
  }
  // Under the same lock as the ledger hook; if it cannot be taken the push is still allowed and the next one asks again.
  updateLedger((cur) => {
    cur.pushes.push({ at: new Date().toISOString(), head, supervisor: sup.at(-1)?.agentId ?? null, crossExaminer: cross.at(-1)?.agentId ?? null });
  });
  process.exit(0);
});
process.on("uncaughtException", () => process.exit(0));
