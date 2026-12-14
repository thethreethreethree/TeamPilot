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

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const attrNames = (a: ts.JsxAttributes) => a.properties.map((p) => (ts.isJsxAttribute(p) ? p.name.getText() : "..."));
const announces = (a: ts.JsxAttributes) => {
  const n = attrNames(a);
  return n.includes("role") || n.includes("aria-live") || n.includes("...");
};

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
      const name = ts.isIdentifier(l) ? l.text : ts.isPropertyAccessExpression(l) ? l.name.text : null;
      let r: ts.Expression = n.right;
      while (ts.isParenthesizedExpression(r)) r = r.expression;
      const el = ts.isJsxElement(r) ? r.openingElement : ts.isJsxSelfClosingElement(r) ? r : null;
      if (name && (ERR.test(name) || NOTICE.test(name)) && el && ["p", "div", "span"].includes(el.tagName.getText())) {
        if (!announces(el.attributes) && !insideLive(n)) lines.push(sf.getLineAndCharacterOfPosition(el.getStart()).line + 1);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return lines;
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
  });

  it("no screen shows an error a screen reader never hears", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      for (const line of silentErrors(readFileSync(f, "utf8"), f)) offenders.push(`${relative(process.cwd(), f)}:${line}`);
    }
    expect(offenders).toEqual([]);
  });
});
