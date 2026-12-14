import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/**
 * EVERY FORM CONTROL HAS A NAME A SCREEN READER CAN SAY (2026-12-15).
 *
 * A sweep found textareas and file pickers with nothing to announce: the Care product-context box, the widget's
 * allowed-origins list and logo upload, the decision "situation" box, the onboarding product field, both schedule-file
 * pickers, and the door goal's two number boxes (whose only hint was "e.g. 2"). A screen-reader user heard "edit text"
 * or "choose file" with no idea which. Each now carries an aria-label matching its visible heading; this keeps new
 * controls from shipping without one.
 *
 * A control counts as named when it has aria-label, aria-labelledby, an id (a <label htmlFor> or <Field> can point at
 * it), a placeholder (browsers fall back to it), sits inside a <label>, <Field> or <FormField>, spreads props from a caller, or is
 * not shown at all (type="hidden", aria-hidden, or a hidden picker opened by a visible button).
 */
const CONTROLS = new Set(["input", "select", "textarea"]);
// FormField (admin CRM detail) renders a real <label> around its child.
const WRAPPERS = new Set(["label", "Field", "FormField"]);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

function attr(attrs: ts.JsxAttributes, name: string): ts.JsxAttribute | undefined {
  return attrs.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
}

function literal(a: ts.JsxAttribute | undefined): string | null {
  if (!a?.initializer) return null;
  if (ts.isStringLiteral(a.initializer)) return a.initializer.text;
  const e = ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined;
  return e && ts.isStringLiteral(e) ? e.text : null;
}

export function unnamedControls(source: string, file = "x.tsx"): number[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText();
      if (CONTROLS.has(tag)) {
        const a = node.attributes;
        const named =
          a.properties.some((p) => ts.isJsxSpreadAttribute(p)) ||
          ["aria-label", "aria-labelledby", "id", "placeholder", "aria-hidden"].some((n) => attr(a, n)) ||
          literal(attr(a, "type")) === "hidden" ||
          /(^|\s)hidden(\s|$)/.test(literal(attr(a, "className")) ?? "");
        let wrapped = false;
        for (let p: ts.Node | undefined = node.parent; p && !wrapped; p = p.parent) {
          if (ts.isJsxElement(p) && WRAPPERS.has(p.openingElement.tagName.getText())) wrapped = true;
        }
        if (!named && !wrapped) lines.push(sf.getLineAndCharacterOfPosition(node.getStart()).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return lines;
}

describe("every form control has an accessible name", () => {
  it("the check catches an unnamed control and passes a named one", () => {
    expect(unnamedControls(`const a = <textarea value={v} onChange={(e) => s(e.target.value)} rows={4} />;`)).toEqual([1]);
    expect(unnamedControls(`const a = <input type="file" onChange={(e) => { if (n >= 1) go(); }} />;`)).toEqual([1]);
    expect(unnamedControls(`const a = <textarea aria-label="Product context" value={v} />;`)).toEqual([]);
    expect(unnamedControls(`const a = <label>Name <input value={v} /></label>;`)).toEqual([]);
    expect(unnamedControls(`const a = <Field label="Name"><input value={v} /></Field>;`)).toEqual([]);
    expect(unnamedControls(`const a = <input ref={r} type="file" className="hidden" />;`)).toEqual([]);
    expect(unnamedControls(`const a = <input {...props} />;`)).toEqual([]);
  });

  it("no screen ships a control a screen reader can only call 'edit text'", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      for (const line of unnamedControls(readFileSync(f, "utf8"), f)) offenders.push(`${relative(process.cwd(), f)}:${line}`);
    }
    expect(offenders).toEqual([]);
  });
});
