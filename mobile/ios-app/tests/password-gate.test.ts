import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newPasswordProblem } from '@/lib/password-policy';

// 2026-12-09: a rep added with the team's shared password must replace it on the phone too.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the phone refuses what the server refuses, and accepts what it accepts', () => {
  const server = read('../../../src/lib/auth/passwordPolicy.ts');
  // the same terms the server's validateStrongPassword checks
  assert.match(server, /pw\.length < 8/);
  assert.match(server, /const SPECIAL = \/\[\^A-Za-z0-9\\s\]\//);
  for (const [pw, ok] of [
    ['Team@2026', true],
    ['short1!A', true],
    ['Sh0rt!', false],
    ['alllowercase1!', false],
    ['ALLUPPER1!', false],
    ['NoDigits!!', false],
    ['NoSpecial12', false],
    ['Space 12Aa', false],
  ] as const) {
    assert.equal(newPasswordProblem(pw, pw) === null, ok, pw);
  }
  assert.equal(newPasswordProblem('Team@2026', 'Team@2027'), 'The two passwords do not match.');
});

test('the gate reads the flag fresh, fails open, and wraps the signed-in app', () => {
  const lib = read('../src/lib/password-gate.ts');
  assert.match(lib, /\.select\('must_change_password'\)/);
  assert.match(lib, /if \(error\) return false;/);
  assert.match(lib, /return data\?\.must_change_password === true;/);
  const gate = read('../src/components/password-gate.tsx');
  assert.match(gate, /coachPost<\{ ok: boolean \}>\('\/api\/team\/set-password', \{ password: pw \}\)/);
  const layout = read('../src/app/(app)/_layout.tsx');
  assert.match(layout, /<PasswordGate userId=\{userId\}>\n    <Stack/);
});
