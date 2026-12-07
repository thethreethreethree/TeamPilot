/**
 * Pulse part 3 — account recaps (Gong F30.7 weekly recaps). Pinned: the route asked for, a reply that isn't the list is
 * a failure (never "no recaps"), the card's title fallback, and that the screen loads recaps on their own and says so
 * when they fail.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { accountTitle, isAccountsReply, PULSE_ACCOUNTS_PATH, type PulseAccount } from '@/lib/pulse';

const a: PulseAccount = { accountId: 'a1', name: ' Acme ', at: '2026-12-06T10:00:00Z', standing: 'Keen.', risks: [], nextSteps: [] };

test('asks the website route for account recaps', () => {
  assert.equal(PULSE_ACCOUNTS_PATH, '/api/coach/remote/pulse/accounts');
});

test('only the promised list counts as a reply', () => {
  assert.equal(isAccountsReply({ days: 7, accounts: [] }), true);
  assert.equal(isAccountsReply({ error: 'x' }), false);
  assert.equal(isAccountsReply(null), false);
  assert.equal(isAccountsReply({ accounts: 'no' }), false);
});

test('title is the account name, trimmed; a nameless account still reads', () => {
  assert.equal(accountTitle(a).title, 'Acme');
  assert.equal(accountTitle({ ...a, name: null }).title, 'An account');
  assert.equal(accountTitle({ ...a, name: '  ' }).title, 'An account');
  assert.match(accountTitle(a).byline, /^Recap of its latest calls · /);
});

test('the screen loads recaps on their own and shows a failure, not an empty week', () => {
  const src = readFileSync(new URL('../src/app/(app)/pulse.tsx', import.meta.url), 'utf8');
  assert.match(src, /coachGet<unknown>\(PULSE_ACCOUNTS_PATH\)/);
  assert.match(src, /if \(!isAccountsReply\(d\)\) throw/);
  assert.match(src, /accountsError \?/);
  assert.match(src, /void loadAccounts\(\);/);
});
