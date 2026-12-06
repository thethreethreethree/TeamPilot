/**
 * The passcode rule (Gong F30.9): the app refuses to run on a phone with no passcode, and ONLY then.
 *
 * Both directions matter. Letting an unprotected phone in defeats the rule; blocking on anything but a clear
 * "no passcode" (a failed check, an unknown value) would lock reps out of their work because of a bug.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { blocksApp, deviceLockVerdict } from '@/lib/device-lock';

test('no passcode (NONE = 0) is unprotected, and blocks the app', () => {
  assert.equal(deviceLockVerdict(0), 'unprotected');
  assert.equal(blocksApp(deviceLockVerdict(0)), true);
});

test('a passcode (SECRET = 1) or Face ID / Touch ID (2, 3) is protected, and lets the rep in', () => {
  for (const level of [1, 2, 3]) {
    assert.equal(deviceLockVerdict(level), 'protected', `level ${level}`);
    assert.equal(blocksApp(deviceLockVerdict(level)), false, `level ${level}`);
  }
});

test('a check that failed or returned something unknown never blocks', () => {
  for (const level of [undefined, null, '0', -1, 4, Number.NaN, {}]) {
    assert.equal(deviceLockVerdict(level), 'unknown', String(level));
    assert.equal(blocksApp(deviceLockVerdict(level)), false, String(level));
  }
});

test('the gate wraps the whole app, sign-in included, and re-checks when the app returns', () => {
  const layout = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../src/components/passcode-gate.tsx', import.meta.url), 'utf8');
  // Outside AuthProvider, so a signed-out phone is stopped before the sign-in form too.
  assert.match(layout, /<PasscodeGate>\s*<AuthProvider>/);
  // Back from Settings with a passcode set, the app opens without a restart.
  assert.match(gate, /AppState\.addEventListener\('change'/);
  assert.match(gate, /getEnrolledLevelAsync\(\)/);
  // The block decision goes through the one rule above (§2.2), not a re-derived comparison.
  assert.match(gate, /blocksApp\(/);
  assert.doesNotMatch(gate, /===\s*0\b|SecurityLevel\.NONE/);
});
