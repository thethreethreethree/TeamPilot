import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/**
 * AN ERROR THAT APPEARS IS ANNOUNCED (2026-12-15).
 *
 * 139 error lines across 100 screens appeared after an action — "Couldn't save", "Couldn't load your team" — as plain
 * text. A sighted user saw them; a screen-reader user heard nothing and believed the action had worked. Each now
 * carries role="alert". This keeps the next one from shipping silent.
 *
 * The rule: `<errorish> && <p|div|span>` must give the element role or aria-live, or sit inside an element that does.
 * "Errorish" is a condition named error / err / *Error / *Err / failed / *Failed / *Failure. A notice condition
 * (notice / msg / message / saved / sent / success / done and their suffixed forms) follows the same rule; 28 such lines
 * gained role="status" the same day.
 */
const ERR = /^(error|err|[a-z]\w*Error|[a-z]\w*Err|failed|[a-z]\w*Failed|[a-z]\w*Failure)$/;
/** A notice ("Saved", "Sent", or a msg that may carry either outcome) is announced politely with role="status". */
const NOTICE = /^(notice|msg|message|saved|sent|success|done|[a-z]\w*Notice|[a-z]\w*Msg|[a-z]\w*Saved|[a-z]\w*Sent)$/;

/** A line that tells the reader something failed: "Couldn't load…", "Couldn&apos;t read…". */
const FAILURE_SENTENCE = /^(?:Couldn|(?:We|I) couldn)(?:'|&apos;|\u2019)t\b/;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/**
 * Only a live region is heard when it changes: role alert, status or log, or aria-live. Any role at all used to count, so
 * a failure line inside role="dialog" (team passwords) or a role="list" passed while a screen reader stayed silent
 * (2026-12-24). A role given as an expression, or a spread, is trusted as before.
 */
const LIVE_ROLE = /^(alert|status|log)$/;
const announces = (a: ts.JsxAttributes) =>
  a.properties.some((p) => {
    if (!ts.isJsxAttribute(p)) return true;
    const name = p.name.getText();
    if (name === "aria-live") return true;
    if (name !== "role") return false;
    const v = p.initializer;
    if (v && ts.isStringLiteral(v)) return LIVE_ROLE.test(v.text);
    return true;
  });

/**
 * Components that render their own live region. A wrapper whose content is one of them is heard: LoadFailedLine renders
 * role="alert" (pinned below). Putting role="alert" on the wrapper as well would announce the failure twice (2026-12-24:
 * the feedback list and the provider tiles wrap it in a card).
 */
const LIVE_COMPONENTS = new Set(["LoadFailedLine"]);
const wrapsLive = (r: ts.Expression) =>
  ts.isJsxElement(r) &&
  r.children.some(
    (c) =>
      (ts.isJsxElement(c) && LIVE_COMPONENTS.has(c.openingElement.tagName.getText())) ||
      (ts.isJsxSelfClosingElement(c) && LIVE_COMPONENTS.has(c.tagName.getText())),
  );

export function silentErrors(source: string, file = "x.tsx"): number[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines: number[] = [];
  const insideLive = (n: ts.Node) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isJsxElement(p) && announces(p.openingElement.attributes)) return true;
    return false;
  };
  const visit = (n: ts.Node) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      const l = n.left;
      // A state compared to an error word (`state.kind === "error"`, `status === "failed"`) gates an error line too;
      // the set-password page's rule line was missed this way (2026-12-15).
      const compared =
        ts.isBinaryExpression(l) &&
        [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(l.operatorToken.kind) &&
        [l.left, l.right].some((x) => ts.isStringLiteral(x) && /^(error|failed|failure)$/.test(x.text));
      const name = compared ? "error" : ts.isIdentifier(l) ? l.text : ts.isPropertyAccessExpression(l) ? l.name.text : null;
      let r: ts.Expression = n.right;
      while (ts.isParenthesizedExpression(r)) r = r.expression;
      const el = ts.isJsxElement(r) ? r.openingElement : ts.isJsxSelfClosingElement(r) ? r : null;
      if (name && (ERR.test(name) || NOTICE.test(name)) && el && ["p", "div", "span"].includes(el.tagName.getText())) {
        if (!announces(el.attributes) && !wrapsLive(r) && !insideLive(n)) lines.push(sf.getLineAndCharacterOfPosition(el.getStart()).line + 1);
      }
    }
    // `error ? <p>…</p> : …` shows the same line as `error && <p>…</p>`.
    if (ts.isConditionalExpression(n)) {
      const c = n.condition;
      const name = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : null;
      let r: ts.Expression = n.whenTrue;
      while (ts.isParenthesizedExpression(r)) r = r.expression;
      const el = ts.isJsxElement(r) ? r.openingElement : ts.isJsxSelfClosingElement(r) ? r : null;
      if (name && ERR.test(name) && el && ["p", "div", "span"].includes(el.tagName.getText())) {
        if (!announces(el.attributes) && !wrapsLive(r) && !insideLive(n)) lines.push(sf.getLineAndCharacterOfPosition(el.getStart()).line + 1);
      }
    }
    // A failure sentence however it is reached (2026-12-21): `if (failed) return <p>Couldn't load…</p>` escaped both
    // checks above, and about seventy load failures were plain text. The line is named by what it says, not by syntax.
    if (ts.isJsxElement(n) && ["p", "div", "span"].includes(n.openingElement.tagName.getText())) {
      const first = n.children.find((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
      if (first && ts.isJsxText(first) && FAILURE_SENTENCE.test(first.text.trim())) {
        if (!announces(n.openingElement.attributes) && !insideLive(n)) lines.push(sf.getLineAndCharacterOfPosition(n.openingElement.getStart()).line + 1);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...new Set(lines)];
}

describe("an error that appears is announced", () => {
  it("the check catches a silent error line and passes an announced one", () => {
    expect(silentErrors(`const a = <div>{error && <p className="x">{error}</p>}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{saveFailed && (<span>Couldn't save</span>)}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{error && <p role="alert">{error}</p>}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div aria-live="polite">{error && <p>{error}</p>}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{notice && <p>{notice}</p>}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{msg && <p role="status">{msg}</p>}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{loading && <p>Loading</p>}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{state.kind === "error" && <p>{state.message}</p>}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{st.status === "failed" && (<p role="alert">x</p>)}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{state.kind === "idle" && <p>Ready</p>}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{failed ? <p>Couldn't load</p> : <List />}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{loadError ? (<p role="alert">x</p>) : null}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{loading ? <p>Loading</p> : null}</div>;`)).toEqual([]);
    expect(silentErrors(`function A() { if (failed) return <p className="x">Couldn&apos;t load the forecast.</p>; return null; }`)).toEqual([1]);
    expect(silentErrors(`function A() { if (failed) return <p role="status">Couldn&apos;t load.</p>; return null; }`)).toEqual([]);
    expect(silentErrors(`const a = <div role="alert"><span>Couldn't read it</span></div>;`)).toEqual([]);
    // A dialog or a list is not a live region (2026-12-24).
    expect(silentErrors(`const a = <div role="dialog"><p className="x">Couldn&apos;t load the team passwords.</p></div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <div>{error && <p role="note">{error}</p>}</div>;`)).toEqual([1]);
    expect(silentErrors(`const a = <p>Could not be clearer</p>;`)).toEqual([]);
    // "We couldn't…" is the same failure said in the first person (supervisor 2026-12-21: EloguardDownload slipped past).
    expect(silentErrors(`const a = <div>{unknown && <p className="x">We couldn&apos;t check access just now.</p>}</div>;`)).toEqual([1]);
    // A lowercase per-row label inside a list is not a sentence the guard reads.
    expect(silentErrors(`const a = <li>{x === null && <span>couldn&apos;t check contact preference</span>}</li>;`)).toEqual([]);
    // A card around LoadFailedLine is heard through it; a card around plain text is not.
    expect(silentErrors(`const a = <div>{capsFailed && (<div className="mb-3"><LoadFailedLine onRetry={r}>Couldn&apos;t read it.</LoadFailedLine></div>)}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{loadFailed ? (<div className="card"><LoadFailedLine onRetry={r}>x</LoadFailedLine></div>) : null}</div>;`)).toEqual([]);
    expect(silentErrors(`const a = <div>{capsFailed && (<div className="mb-3"><p>Couldn&apos;t read it.</p><Other /></div>)}</div>;`)).toEqual([1]);
  });

  it("every component trusted as a live region renders one", () => {
    for (const name of LIVE_COMPONENTS) {
      const src = readFileSync(join(process.cwd(), "src", "components", "ui", `${name}.tsx`), "utf8");
      expect(src).toMatch(/role="alert"/);
    }
  });

  it("no screen shows an error a screen reader never hears", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      for (const line of silentErrors(readFileSync(f, "utf8"), f)) offenders.push(`${relative(process.cwd(), f)}:${line}`);
    }
    expect(offenders).toEqual([]);
  });
});
