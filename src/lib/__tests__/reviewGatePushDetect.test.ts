import { describe, it, expect, beforeAll } from "vitest";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The review gate refuses a push until a supervisor and a cross-examiner have finished (owner's standing rule,
 * 2026-12-24). Its push detector decides what counts as a push. Cross-examination round 3 found the regex version let
 * pushes through (an apostrophe in a commit message, env/sudo/command wrappers, `git -P push`, `bash -ic`) and blocked
 * commit messages that only mentioned `bash -c 'git push'`; the supervisor added a line continuation, `echo git push`
 * and a trailing comment. These are its cases, both directions.
 */
let isPush: (cmd: string) => boolean;
beforeAll(async () => {
  const mod = (await import(pathToFileURL(join(process.cwd(), ".claude/hooks/push-detect.mjs")).href)) as { isPush: (c: string) => boolean };
  isPush = mod.isPush;
});

const PUSHES = [
  "git push",
  "git push origin main",
  `git commit -m "fix the user's page" && git push origin main && echo 'done'`,
  `git commit -m "it's" && git push`,
  "git --no-pager push",
  "git -P push",
  "git --git-dir=.git push",
  "git --git-dir x push",
  "git --work-tree /r push",
  "git -C . push",
  "git -c user.name=x push",
  "VAR=x git push",
  "env FOO=1 git push",
  "command git push",
  "sudo git push",
  "time git push",
  "nohup git push",
  "exec git push",
  "/usr/bin/git push",
  "\\git push",
  "{ git push; }",
  "! git push",
  "`git push`",
  "$(git push)",
  "eval git push",
  "eval 'git push'",
  "bash -c 'git push'",
  "bash -lc 'git push'",
  "bash -ic 'git push'",
  "bash -e -c 'git push'",
  "bash -c -- 'git push'",
  'sh -c "cd x && git push origin main"',
  "cd /tmp && git push",
  "if true; then git push; fi",
  "git push --dry-run",
  "git \\\npush origin main",
  "sudo -u deploy git push",
  "if git push; then echo ok; fi",
  "npm test && git push # ship it",
];
const NOT_PUSHES = [
  "git status",
  "git pushx",
  "git push-foo",
  "git stash push",
  "git log --grep push",
  "echo 'git push'",
  'git commit -m "git push later"',
  `git commit -m "docs: never run bash -c 'git push' by hand"`,
  "cat <<'EOF'\ngit push\nEOF",
  "cat > notes.md <<'EOF'\nrun bash -c 'git push' later\nEOF\necho ok",
  "bash -c 'echo hi'",
  "grep -n push .claude/hooks/review-gate.mjs",
  "echo git push",
  "npm test # then git push",
  "printf '%s' done # git push later",
  "",
];

describe("review gate push detection", () => {
  it.each(PUSHES)("counts %j as a push", (cmd) => expect(isPush(cmd)).toBe(true));
  it.each(NOT_PUSHES)("does not count %j as a push", (cmd) => expect(isPush(cmd)).toBe(false));
});
