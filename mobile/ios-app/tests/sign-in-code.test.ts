/**
 * Sign-in codes on the phone. Pinned: the database's verdict (rss_mfa_ok) is consumed, never re-derived — only an explicit
 * false asks for a code, a failed check doesn't trap anyone; the code is 6 digits however it's typed; the verified
 * authenticator is the one challenged; a wrong code and a dead connection say different things; and the gate and
 * provider are wired to all of it.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { codeDigits, codeFailureKind, codeFailureMessage, codeVerdict, verifiedTotp } from '@/lib/sign-in-code';

test('only an explicit false from the database asks for a code', () => {
  assert.equal(codeVerdict(false, null), 'needed');
  assert.equal(codeVerdict(true, null), 'clear');
  assert.equal(codeVerdict(null, null), 'unknown');
  assert.equal(codeVerdict(false, { message: 'offline' }), 'unknown');
  assert.equal(codeVerdict('false', null), 'unknown');
});

test('the code is six digits, spaces and dashes allowed', () => {
  assert.equal(codeDigits('123456'), '123456');
  assert.equal(codeDigits(' 123 456 '), '123456');
  assert.equal(codeDigits('123-456'), '123456');
  for (const bad of ['12345', '1234567', '12a456', '']) assert.equal(codeDigits(bad), null);
});

test('the verified TOTP authenticator is the one challenged', () => {
  assert.equal(verifiedTotp({ totp: [{ id: 'a', status: 'unverified' }, { id: 'b', status: 'verified' }] }), 'b');
  assert.equal(verifiedTotp({ totp: [{ id: 'a', status: 'unverified' }] }), null);
  assert.equal(verifiedTotp(null), null);
});

test('a wrong code and a dead connection say different things', () => {
  assert.equal(codeFailureKind({ name: 'AuthApiError', status: 422 }), 'mismatch');
  assert.equal(codeFailureKind({ name: 'AuthApiError', status: 400 }), 'mismatch');
  assert.equal(codeFailureKind({ name: 'AuthRetryableFetchError', status: 0 }), 'network');
  assert.equal(codeFailureKind({ name: 'AuthRetryableFetchError', status: 502 }), 'network');
  assert.equal(codeFailureKind({ name: 'AuthApiError', status: 500 }), 'network');
  assert.equal(codeFailureKind({}), 'network');
  assert.notEqual(codeFailureMessage('mismatch'), codeFailureMessage('network'));
});

test('the provider asks the database rule and re-judges every session change', () => {
  const src = readFileSync(new URL('../src/lib/auth-context.tsx', import.meta.url), 'utf8');
  assert.match(src, /\.rpc\("rss_mfa_ok"\)/);
  assert.match(src, /codeVerdict\(data, error\)/);
  assert.match(src, /setStatus\(v === "needed" \? "needsCode" : "signedIn"\)/);
  assert.match(src, /onAuthStateChange\(\(_event, next\) => \{[\s\S]*settle\(next\);/);
  assert.match(src, /seq === checkSeq\.current/);
  assert.match(src, /challengeAndVerify\(\{ factorId, code \}\)/);
});

test('the gate sends a code-needing session to the code screen, and a signed-out one off it', () => {
  const src = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8');
  assert.match(src, /status === 'needsCode' && !\(inAuthGroup && \(screen === 'sign-in-code' \|\| screen === 'report-problem'\)\)/);
  assert.match(src, /router\.replace\('\/\(auth\)\/sign-in-code'\)/);
  assert.match(src, /status === 'signedOut' && \(!inAuthGroup \|\| screen === 'sign-in-code'\)/);
  const screen = readFileSync(new URL('../src/app/(auth)/sign-in-code.tsx', import.meta.url), 'utf8');
  assert.match(screen, /textContentType="oneTimeCode"/);
  assert.match(screen, /signOut\(\)/);
});
