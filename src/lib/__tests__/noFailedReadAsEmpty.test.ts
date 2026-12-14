import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A SCREEN MAY NOT TURN A FAILED READ INTO AN EMPTY ONE (2026-11-23).
 *
 * `fetch(url).then((r) => (r.ok ? r.json() : { review: null }))` answers a server error with exactly what "none yet"
 * looks like. Swept on 2026-11-23, that one shape had a coaching tab offering a PAID re-run of a review that existed,
 * a door goal form that wiped a saved value on save, "not enrolled" for an enrolled rep, and more. Every instance was
 * replaced with an explicit failed state; this keeps the shape from coming back. A route that answers "none" does so
 * with 200 + an empty value; a non-OK response is a failure and must be treated as one.
 */
const PATTERN = /r\.ok \? r\.json\(\) : \{[^}]*(null|\[\]|false)/;

/**
 * Deliberate fallbacks, each with its reason. Macro Mode off = the FULL module, which is always safe: a failed read can
 * only show more, never hide anything or invite a wrong action (the Remote Sales switch does the same, tested in
 * RemoteMacroToggle.render.test.tsx). Anything else must not be added here without a reason as strong.
 */
const ALLOWED: Record<string, string> = {
  "src/components/sales-coach/SalesCoachShell.tsx": "Macro Mode read fails → full sidebar (safe default)",
  "src/app/dashboard/sales-coach/page.tsx": "Macro Mode read fails → full dashboard (safe default)",
};

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("no failed read is presented as an empty one", () => {
  it("the pattern catches the shape that caused it", () => {
    expect(PATTERN.test(".then((r) => (r.ok ? r.json() : { review: null }))")).toBe(true);
    expect(PATTERN.test(".then((r) => (r.ok ? r.json() : { drafts: [] }))")).toBe(true);
    expect(PATTERN.test(".then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))")).toBe(false);
  });

  it("no screen has it", () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const f of files(join(root, dir))) {
        readFileSync(f, "utf8").split("\n").forEach((line, i) => {
          const rel = relative(root, f);
          if (PATTERN.test(line) && !(rel in ALLOWED && /macro-mode|enabled: false/.test(line))) hits.push(`${rel}:${i + 1}`);
        });
      }
    }
    expect(hits).toEqual([]);
  });
});

/**
 * THE NULL FORM (2026-11-23, second sweep). `r.ok ? r.json() : null` escaped the pattern above (it maps to null, not to
 * { x: null }) and hid the same failure: a rep with points read "No coached pitches yet", a manager's Assign picker and
 * "Whose pipeline" list were silently empty. Those were fixed. What remains are reads that only LABEL something already
 * on screen (names on chips, a first name in a greeting, the voice badge's "unknown") — a failure there shows less
 * decoration, never a false "none". Each is listed by file and count; a new one anywhere fails.
 */
const NULL_PATTERN = /r\.ok \? r\.json\(\) : null\)/g;
const NULL_ALLOWED: Record<string, [number, string]> = {
  "src/components/sales-coach/CoachingInbox.tsx": [1, "team names on inbox rows; ids still show"],
  "src/components/sales-coach/RecordingsTab.tsx": [1, "share-with name suggestions"],
  "src/components/sales-coach/StartSessionPanel.tsx": [1, "voice badge: a failure reads as 'unknown' (null), not 'not enrolled'"],
  "src/components/sales-coach/RepArena.tsx": [1, "leaderboard rank only; the points read above it fails loud"],
  "src/components/remote-sales/RemoteToday.tsx": [1, "first name in the greeting"],
  "src/components/remote-sales/RemoteCallComments.tsx": [1, "@mention name suggestions"],
  "src/components/remote-sales/TeamActivity.tsx": [1, "teammate names on feed lines (a failure shows 'A rep'); the feed read itself fails loud"],
  "src/components/sales-coach/RemoteCallPanel.tsx": [1, "library folder-name suggestions (2026-11-25); the field still takes any name typed"],
  "src/app/dashboard/sales-coach/analytics/page.tsx": [1, "the next line turns null into setSkillsError(true) — the failure IS shown"],
};

describe("the null form of a failed read", () => {
  it("the pattern catches it", () => {
    expect(".then((r) => (r.ok ? r.json() : null))".match(NULL_PATTERN)?.length).toBe(1);
  });
  it("only label reads keep it, each counted", () => {
    const root = process.cwd();
    const bad: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const f of files(join(root, dir))) {
        const rel = relative(root, f);
        const n = (readFileSync(f, "utf8").match(NULL_PATTERN) ?? []).length;
        const allowed = NULL_ALLOWED[rel]?.[0] ?? 0;
        if (n !== allowed) bad.push(`${rel}: ${n} (allowed ${allowed})`);
      }
    }
    // Also fails when an allowance is spare (a fixed file must have its entry removed).
    for (const rel of Object.keys(NULL_ALLOWED)) {
      try {
        statSync(join(root, rel));
      } catch {
        bad.push(`${rel}: listed but missing`);
      }
    }
    expect(bad).toEqual([]);
  });
});

/**
 * THE ELSE FORM (2026-11-23, third sweep). `if (res && res.ok) setList(...); else setList([]);` — a failed response set
 * to the same empty list a real "none" gives. Both team-password dialogs did it ("No team password yet — create one",
 * inviting a duplicate). Caught here: an `else` that sets an empty list/zero/false within a few lines after an `.ok`
 * check. A failure must set a failed state instead.
 */
export function elseEmptyAfterOk(src: string): number {
  let n = 0;
  for (const m of src.matchAll(/else\s+set\w+\(\s*(\[\]|0|false)\s*\)/g)) {
    const before = src.slice(Math.max(0, (m.index ?? 0) - 300), m.index);
    if (/\.ok\b/.test(before)) n++;
  }
  return n;
}

describe("the else form of a failed read", () => {
  it("catches the dialogs' old shape, not an unrelated reset", () => {
    expect(elseEmptyAfterOk(`if (res && res.ok) setList((await res.json()).passwords ?? []);\n    else setList([]);`)).toBe(1);
    expect(elseEmptyAfterOk(`if (res && res.ok) {\n  const d = await res.json();\n  setPasswords(d.passwords);\n} else setPasswords([]);`)).toBe(1);
    expect(elseEmptyAfterOk(`useEffect(() => { if (sel) void loadLines(sel); else setLines([]); }, [sel]);`)).toBe(0);
  });
  it("no screen has it", () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const f of files(join(root, dir))) {
        const n = elseEmptyAfterOk(readFileSync(f, "utf8"));
        if (n) hits.push(`${relative(root, f)}: ${n}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

/**
 * THE UNGUARDED WRITE (2026-12-15). `const res = await fetch(url, { method: "POST" … }); const j = await res.json();`
 * with no enclosing try: a dropped connection or an HTML error page throws before the failure branch, so the click does
 * nothing visible and a busy flag set first stays set. Swept on 2026-12-15 (49 Finance writes, the Accounts Save tab,
 * the problem dismissal, the widget logo upload) onto sendJson, which never throws. A write's answer is read with
 * sendJson, inside a try, or with `.json().catch(...)`.
 */
export function unguardedWrites(src: string): number[] {
  const lines = src.split("\n");
  const out: number[] = [];
  lines.forEach((line, i) => {
    const m = line.match(/const (\w+) = await fetch\(/);
    if (!m) return;
    const v = m[1]!;
    // The fetch's own segment: up to the next fetch, at most 20 lines.
    const seg: string[] = [];
    for (let k = i; k < Math.min(lines.length, i + 20); k++) {
      if (k > i && /await fetch\(/.test(lines[k]!)) break;
      seg.push(lines[k]!);
    }
    const text = seg.join("\n");
    // The method must be in the fetch call itself (up to the line that closes it), not a later signature.
    const closeAt = seg.findIndex((l) => /\);\s*$/.test(l));
    const call = seg.slice(0, closeAt < 0 ? seg.length : closeAt + 1).join("\n");
    if (!/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(call)) return;
    if (!new RegExp(`await ${v}\\.json\\(\\)(?!\\.catch)`).test(text)) return;
    const indent = line.length - line.trimStart().length;
    const tried = lines.slice(Math.max(0, i - 60), i).some((a) => /^\s*try \{/.test(a) && a.length - a.trimStart().length < indent);
    if (!tried) out.push(i + 1);
  });
  return out;
}

const WRITE_ALLOWED: Record<string, string> = {
  "src/app/dashboard/files/page.tsx": "uploadOneFile throws on purpose; ClassificationModal catches and shows the error inline",
};

describe("the unguarded write", () => {
  it("catches the Finance shape, not a guarded one", () => {
    const bad = `async function save() {\n  const res = await fetch("/x", {\n    method: "POST",\n  });\n  const j = await res.json();\n}`;
    const tried = `async function save() {\n  try {\n    const res = await fetch("/x", {\n      method: "POST",\n    });\n    const j = await res.json();\n  } catch {}\n}`;
    const caught = `const res = await fetch("/x", { method: "POST" });\nconst j = await res.json().catch(() => ({}));`;
    const read = `const res = await fetch("/x");\nconst j = await res.json();`;
    expect(unguardedWrites(bad)).toEqual([2]);
    expect(unguardedWrites(tried)).toEqual([]);
    expect(unguardedWrites(caught)).toEqual([]);
    expect(unguardedWrites(read)).toEqual([]);
  });
  it("no screen has it", () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const f of files(join(root, dir))) {
        const rel = relative(root, f);
        if (rel in WRITE_ALLOWED) continue;
        for (const n of unguardedWrites(readFileSync(f, "utf8"))) hits.push(`${rel}:${n}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

/**
 * THE UNCAUGHT WRITE CALL (2026-12-15, second sweep). The same failure with no json read at all:
 * `setBusy(true); const res = await fetch(url, { method: "DELETE" }); setBusy(false); if (!res.ok) toast(...)` — a
 * dropped connection throws at the fetch, so busy never clears and nothing is said. Any awaited POST/PATCH/PUT/DELETE
 * fetch must sit in a try, carry a `.catch`, or go through sendJson. The listed files throw on purpose into a caller that
 * catches and shows the error.
 */
export function uncaughtWriteCalls(src: string): number[] {
  const lines = src.split("\n");
  const out: number[] = [];
  lines.forEach((line, i) => {
    if (!/= await fetch\(/.test(line)) return;
    const seg: string[] = [];
    for (let k = i; k < Math.min(lines.length, i + 20); k++) {
      seg.push(lines[k]!);
      if (/\)(\.catch\([^)]*\)\))?;\s*$/.test(lines[k]!)) break;
    }
    const call = seg.join("\n");
    if (!/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(call) || call.includes(".catch(")) return;
    const indent = line.length - line.trimStart().length;
    const tried = lines.slice(Math.max(0, i - 60), i).some((a) => /^\s*try \{/.test(a) && a.length - a.trimStart().length < indent);
    if (!tried) out.push(i + 1);
  });
  return out;
}

const CALL_ALLOWED: Record<string, string> = {
  "src/app/dashboard/files/page.tsx": "uploadOneFile throws; ClassificationModal catches and shows the error inline",
  "src/app/dashboard/sales-coach/roleplay/page.tsx": "post() is only awaited inside send/endReview's try, which sets the error line",
  "src/components/files/TaskAssetsSection.tsx": "uploadDraft throws; ClassificationModal catches",
  "src/components/remote-sales/RecordingConsent.tsx": "confirmRecordingConsent throws by contract; every caller catches",
  "src/components/sales-coach/ProtectionSettings.tsx": "call() is only awaited inside find/erase's try",
};

describe("the uncaught write call", () => {
  it("catches the busy-stuck shape, not a guarded one", () => {
    const bad = `const remove = async () => {\n  setBusy(true);\n  const res = await fetch("/x", { method: "DELETE" });\n  setBusy(false);\n};`;
    const caught = `const r = await fetch("/x", {\n  method: "POST",\n}).catch(() => null);`;
    const sent = `const res = await sendJson("/x", { method: "DELETE" });`;
    expect(uncaughtWriteCalls(bad)).toEqual([3]);
    expect(uncaughtWriteCalls(caught)).toEqual([]);
    expect(uncaughtWriteCalls(sent)).toEqual([]);
  });
  it("no screen has it", () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      for (const f of files(join(root, dir))) {
        const rel = relative(root, f);
        if (rel in CALL_ALLOWED) continue;
        for (const n of uncaughtWriteCalls(readFileSync(f, "utf8"))) hits.push(`${rel}:${n}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
