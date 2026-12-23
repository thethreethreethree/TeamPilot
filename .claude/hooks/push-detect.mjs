// push-detect.mjs — does a shell command run `git push`? Used by review-gate.mjs.
//
// Rewritten as a small tokenizer after cross-examination round 3 (2026-12-24) showed the regex version both letting
// pushes through and blocking things that were not pushes:
//   · an apostrophe inside a double-quoted commit message paired with a later `'` and hid a push between them;
//   · `env git push`, `sudo git push`, `command git push`, `git -P push`, `git --git-dir x push`, `/usr/bin/git push`,
//     `{ git push; }` and `bash -ic '…'` were all missed;
//   · `git commit -m "never run bash -c 'git push'"` and heredoc bodies were treated as pushes.
//
// How it reads a command:
//   1. Heredoc bodies are dropped (they are data, not commands).
//   2. Quotes are read left to right in ONE pass, so a `'` inside "…" is just a character. A quoted string is data,
//      unless it is the script of `sh -c` / `bash -c` (any flags, `--` allowed) or of `eval`: then it is read as a
//      command of its own, recursively.
//   3. What is left is split into simple commands at ; & | newline ( ) { } and backticks. A simple command is a push
//      when it contains a `git` word (bare, `\git`, or a path ending in /git) whose subcommand, after git's global
//      options and their values, is exactly `push`, and `git` is the command being run: only wrappers (env, sudo,
//      time, nohup, exec, command, eval, nice, !), their options and VAR=x may come before it, so `echo git push` is
//      not a push. A backslash line continuation joins the lines and a `#` comment is dropped (supervisor round 3).
// Fails safe where it must guess: `git push --dry-run` counts as a push.

const SH_C = /\b(?:ba|z|da|k)?sh((?:\s+-[A-Za-z]+)*?)\s+-[A-Za-z]*c[A-Za-z]*(?:\s+--)?\s+$/;
const EVAL = /\beval\s+$/;
// git global options that take the NEXT word as their value when written without `=`.
const GIT_OPT_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path", "--list-cmds", "--attr-source"]);

function dropHeredocs(text) {
  return text.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, "\n");
}

/** Splits `text` into unquoted command text and the scripts of `sh -c '…'` / `eval '…'`. */
function readQuotes(text) {
  let bare = "";
  const scripts = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      bare += text[i + 1] === "'" || text[i + 1] === '"' ? "_" : ch + text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      let body = "";
      while (j < text.length && text[j] !== ch) {
        if (ch === '"' && text[j] === "\\" && j + 1 < text.length) {
          body += text[j + 1];
          j += 2;
          continue;
        }
        body += text[j];
        j++;
      }
      // A quoted script for sh -c or eval is a command; any other quoted text is data.
      if (SH_C.test(bare) || EVAL.test(bare)) scripts.push(body);
      bare += "Q";
      i = j + 1;
      continue;
    }
    bare += ch;
    i++;
  }
  return { bare, scripts };
}

const WRAPPERS = new Set(["env", "sudo", "doas", "time", "nohup", "exec", "command", "builtin", "eval", "nice", "ionice", "stdbuf", "caffeinate", "!", "then", "do", "else", "if", "while", "until"]);
// Wrapper options that take the next word as their value (sudo -u root, env -u NAME, nice -n 5).
const WRAPPER_OPT_WITH_VALUE = new Set(["-u", "-g", "-n", "-C", "-S", "-p"]);

function isGitWord(w) {
  const t = w.replace(/^\\/, "");
  return t === "git" || t.endsWith("/git");
}

function simpleCommandPushes(segment) {
  const words = segment.trim().split(/\s+/).filter(Boolean);
  for (let k = 0; k < words.length; k++) {
    if (!isGitWord(words[k])) {
      // Past the wrappers and their options: whatever runs here is not git, so a later "git" is an argument.
      const w = words[k];
      if (WRAPPERS.has(w) || /^\w+=/.test(w)) continue;
      if (w.startsWith("-")) {
        if (WRAPPER_OPT_WITH_VALUE.has(w)) k++;
        continue;
      }
      return false;
    }
    let m = k + 1;
    while (m < words.length && words[m].startsWith("-")) {
      const w = words[m];
      m += !w.includes("=") && GIT_OPT_WITH_VALUE.has(w) ? 2 : 1;
    }
    if (words[m] === "push") return true;
  }
  return false;
}

export function isPush(cmd, depth = 0) {
  if (typeof cmd !== "string" || !cmd) return false;
  const { bare: raw, scripts } = readQuotes(dropHeredocs(cmd.replace(/\\\r?\n/g, " ")));
  // A `#` that starts a word begins a comment, to the end of its line (quotes are already out of the way).
  const bare = raw.replace(/(^|\s)#[^\n]*/g, "$1");
  for (const seg of bare.split(/[;&|\n(){}`]/)) {
    if (simpleCommandPushes(seg)) return true;
  }
  if (depth >= 3) return false;
  return scripts.some((s) => isPush(s, depth + 1));
}
