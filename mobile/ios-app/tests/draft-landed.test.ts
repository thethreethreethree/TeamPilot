/**
 * A held chat message whose send was saved with only the answer lost (sweep 2026-12-26).
 *
 * The screen kept the words and sent them again on its own when the signal came back, so the thread showed the same
 * message twice. And a send that failed while online re-ran the screen's effect and sent again, back to back. These
 * pin the two rules that stop both: a resend first finds the copy already in the thread, and the automatic send gets
 * one try each time the phone comes online.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { draftAction, landedCopy, LANDED_SKEW_MS, UNCHECKED_LINE } from '@/lib/chat/draft';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
const ME = 'u-me';
const held = { body: 'On my way', at: NOW, replyToId: null };
const row = (over: Partial<{ id: string; authorId: string | null; body: string | null; replyToId: string | null; createdAt: string }>) => ({
  id: 'm1',
  authorId: ME,
  body: 'On my way',
  replyToId: null,
  createdAt: new Date(NOW + 1000).toISOString(),
  ...over,
});

test('the copy that reached the thread is found', () => {
  assert.equal(landedCopy([row({})], held, ME)?.id, 'm1');
  // The server's clock may run a little behind the phone's.
  assert.equal(landedCopy([row({ createdAt: new Date(NOW - LANDED_SKEW_MS + 1000).toISOString() })], held, ME)?.id, 'm1');
  // Surrounding spaces are not a different message.
  assert.equal(landedCopy([row({ body: '  On my way ' })], held, ME)?.id, 'm1');
});

test('nothing else is taken for it', () => {
  assert.equal(landedCopy([row({ authorId: 'someone-else' })], held, ME), null);
  assert.equal(landedCopy([row({ body: 'On my way!' })], held, ME), null);
  assert.equal(landedCopy([row({ replyToId: 'q1' })], held, ME), null);
  assert.equal(landedCopy([row({ createdAt: new Date(NOW - LANDED_SKEW_MS - 1000).toISOString() })], held, ME), null);
  // The same words sent a minute earlier and already on screen at the press are not this message.
  assert.equal(landedCopy([row({ id: 'old' })], held, ME, new Set(['old'])), null);
  assert.equal(landedCopy([row({})], { ...held, body: '   ' }, ME), null);
});

test('a reply is matched under its own target', () => {
  assert.equal(landedCopy([row({ replyToId: 'q1' })], { ...held, replyToId: 'q1' }, ME)?.id, 'm1');
});

test('the automatic send gets one try each time the phone comes online', () => {
  assert.equal(draftAction(held, { online: true, now: NOW, spent: false }).kind, 'send');
  assert.equal(draftAction(held, { online: true, now: NOW, spent: true }).kind, 'none');
  // Spent never stops the words coming back to the box.
  assert.equal(draftAction(held, { online: false, now: NOW, spent: true }).kind, 'restore');
});

test('the topic screen reads the thread before any resend and never sends blind', () => {
  const src = readFileSync(new URL('../src/app/(app)/topic/[topicId].tsx', import.meta.url), 'utf8');
  const send = src.slice(src.indexOf('const send = useCallback'), src.indexOf('Send a failed message when the connection comes back'));
  assert.ok(send.length > 0);
  // The read and the check sit before the insert.
  assert.ok(send.indexOf('await listMessages(topicId)') < send.indexOf('await sendMessage('));
  assert.ok(send.indexOf('landedCopy(rows, held') < send.indexOf('await sendMessage('));
  assert.match(send, /setNotice\(UNCHECKED_LINE\);\s*return;/);
  // The read is guarded by the held words alone, nothing that can switch it off.
  assert.match(send, /const held = pending\.current && pending\.current\.body\.trim\(\) === body \? pending\.current : null;/);
  assert.match(send, /if \(held\) \{\s*let rows;/);
  assert.match(send, /autoSpent\.current = true/);
  assert.match(src, /spent: autoSpent\.current/);
  assert.match(src, /if \(isOffline\(online\)\) autoSpent\.current = false/);
  // The poll and the first read also take a copy that turned up.
  assert.equal((src.match(/landedCopy\(rows,/g) ?? []).length, 3);
  assert.doesNotMatch(send, /That did not send\./);
  assert.match(UNCHECKED_LINE, /not sent again/);
});
