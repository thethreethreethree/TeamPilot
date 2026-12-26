import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * Every API handler authenticates, or is on the list of handlers that are public on purpose (review 2026-12-17).
 *
 * Per handler, not per file: a route whose GET checks the caller and whose DELETE does not passes a file-level scan.
 * The markers are coarse on purpose — a sign-in read, an auth helper, a widget token, an API key, a webhook or cron
 * secret — so this is a backstop for "a new handler with no check at all", not a proof that the check is right.
 * A handler may also authenticate through a local helper in the same file.
 */
const AUTH =
  /getUser\(|resolveApiAuth|getCurrentAuthContext|getCurrentCompanyId|\brequire[A-Z]\w*\(|guardExtensionRequest|authenticateApiKey|readResource\(|readCall\(|CRON_SECRET|constantTimeEqual|x-care-session|getCareConversationByToken|callerScopedDb|requireVendorAdmin|salesCoachManagerOrRefusal\(|[Bb]earer/;

const PUBLIC: Record<string, string> = {
  "ai/analyze POST": "retired: answers 410 and does nothing",
  "ai/decision POST": "retired: answers 410 and does nothing",
  "ai/finance POST": "retired: answers 410 and does nothing",
  "ai/marketing POST": "retired: answers 410 and does nothing",
  "auth/sign-in POST": "the sign-in itself",
  "telephony/telnyx/webhook POST": "Telnyx calls it, never a person: the Ed25519 signature over timestamp|body is the check (401 otherwise, 503 with no key set)",
  "care/conversations POST": "the public chat widget starts a conversation, rate-limited; an embed token is checked against its origins",
  "care/widget/bootstrap GET": "the public chat widget loads its customer-safe settings by embed token, rate-limited",
  "care/extension/refresh POST": "the refresh token is the credential, rate-limited",
  "coach/extension/refresh POST": "the refresh token is the credential, rate-limited",
  "eloguard/refresh POST": "the refresh token is the credential, rate-limited",
  "share POST": "the share token is the credential, rate-limited; revoked and expired links answer 410",
  "care/demo/ask POST": "public sales demo, rate-limited",
  "sales/demo/roleplay POST": "public sales demo, rate-limited",
  "mcp GET": "answers 405 only",
  "pilot/validate POST": "checks a pilot access code before sign-up, rate-limited",
  "security-report POST": "public vulnerability report form, rate-limited",
  "team/accept GET": "the invite code is the credential, rate-limited",
};

function handlers(src: string): Array<{ method: string; body: string }> {
  const out: Array<{ method: string; body: string }> = [];
  const re = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    // Skip the parameter list (it may hold braces in a destructured or typed param), then any return type.
    let k = m.index + m[0].length;
    for (let p = 1; k < src.length && p > 0; k++) {
      if (src[k] === "(") p++;
      else if (src[k] === ")") p--;
    }
    const brace = src.indexOf("{", k);
    let depth = 0;
    let j = brace;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}" && --depth === 0) break;
    }
    out.push({ method: m[1]!, body: src.slice(brace, j) });
  }
  return out;
}

function authedHelpers(src: string): string[] {
  const starts = [...src.matchAll(/^(?:async\s+)?function\s+(\w+)|^const\s+(\w+)\s*=/gm)].map((x) => ({ name: (x[1] ?? x[2])!, at: x.index! }));
  const tops = [...src.matchAll(/^(?:export\s|async\s+function\s|function\s|const\s|type\s|interface\s)/gm)].map((x) => x.index!);
  return starts.filter(({ at }) => AUTH.test(src.slice(at, tops.find((t) => t > at) ?? src.length))).map(({ name }) => name);
}

describe("every API handler authenticates or is public on purpose", () => {
  const files = execSync("git ls-files 'src/app/api/**/route.ts'", { encoding: "utf8" }).trim().split("\n");

  it("finds the routes (the scan works)", () => {
    expect(files.length).toBeGreaterThan(400);
  });

  it("no handler lacks a check unless it is listed as public", () => {
    const missing: string[] = [];
    const used = new Set<string>();
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const helpers = authedHelpers(src);
      const route = f.replace(/^src\/app\/api\//, "").replace(/\/route\.ts$/, "");
      for (const h of handlers(src)) {
        const key = `${route} ${h.method}`;
        const ok = AUTH.test(h.body) || helpers.some((n) => new RegExp(`\\b${n}\\(`).test(h.body));
        if (ok) continue;
        if (PUBLIC[key]) used.add(key);
        else missing.push(key);
      }
    }
    expect(missing, `API handler with no authentication check:\n  ${missing.join("\n  ")}`).toEqual([]);
    // A stale entry would quietly exempt a future handler at that path.
    expect(Object.keys(PUBLIC).filter((k) => !used.has(k))).toEqual([]);
  });
});
