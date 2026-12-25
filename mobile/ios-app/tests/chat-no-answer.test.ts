/**
 * Pin, unpin and close when the server did not answer (sweep 2026-12-26).
 *
 * supabase-js hands back a failed fetch as an error with status 0, never a throw, so a pin with no answer was told
 * "You may not be a member of this topic" and a lost close printed the raw exception. Both writes are safe to press
 * again, so the sentence says the write may have landed and that pressing again is safe.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { writeMayHaveLanded } from '@/lib/no-answer';

// Read as source: importing chat-api.ts loads the native Supabase client, which the test runner cannot.
const src = readFileSync(new URL('../src/lib/chat/chat-api.ts', import.meta.url), 'utf8');
const quoted = (re: RegExp) => (src.match(re)?.[1] ?? '');
const PIN_NO_ANSWER = {
  pin: quoted(/\n  pin: '([^']+)'/),
  unpin: quoted(/\n  unpin: '([^']+)'/),
};
const CLOSE_NO_ANSWER = quoted(/export const CLOSE_NO_ANSWER =\s*'([^']+)'/);
const pin = src.slice(src.indexOf('export async function setPinned'), src.indexOf('export const PIN_NO_ANSWER'));
const close = src.slice(src.indexOf('export async function closeTopic'), src.indexOf('export async function fetchTopicDebrief'));

test('a pin with no answer is not blamed on membership', () => {
  assert.ok(pin.indexOf('if (writeMayHaveLanded(status)) return PIN_NO_ANSWER.pin;') > 0);
  assert.ok(pin.indexOf('if (writeMayHaveLanded(status)) return PIN_NO_ANSWER.pin;') < pin.indexOf('You may not be a member'));
  assert.match(pin, /if \(error && writeMayHaveLanded\(status\)\) return PIN_NO_ANSWER\.unpin;/);
  assert.match(PIN_NO_ANSWER.pin, /may or may not have saved/);
  assert.match(PIN_NO_ANSWER.unpin, /may or may not have been removed/);
});

test('a close with no answer says it may have closed, before any raw message', () => {
  assert.ok(close.indexOf('if (writeMayHaveLanded(status)) return CLOSE_NO_ANSWER;') > 0);
  assert.ok(close.indexOf('if (writeMayHaveLanded(status)) return CLOSE_NO_ANSWER;') < close.indexOf('return error.message'));
  assert.match(CLOSE_NO_ANSWER, /may already be closed/);
});

test('a gateway answer or a timeout is read as no answer; a refusal is not (review round 46)', () => {
  for (const s of [0, 408, 502, 503, 504]) assert.equal(writeMayHaveLanded(s), true, String(s));
  for (const s of [200, 201, 400, 401, 403, 404, 409, 500, null, undefined]) assert.equal(writeMayHaveLanded(s), false, String(s));
});
