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

import { boxAfterLanded, draftAction, heldAfterFailure, landedCopy, LANDED_SKEW_MS, pressBaseline, UNCHECKED_LINE } from '@/lib/chat/draft';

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
  // Exactly at the edge of that allowance still counts (review round 47).
  assert.equal(landedCopy([row({ createdAt: new Date(NOW - LANDED_SKEW_MS).toISOString() })], held, ME)?.id, 'm1');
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
  // The poll and the first read also take a copy that turned up, and adopt it (review round 46: counting the calls let a
  // poll that found the copy and did nothing pass).
  assert.equal((src.match(/landedCopy\(rows,/g) ?? []).length, 3);
  assert.match(src, /if \(held && userId && landedCopy\(rows, held, userId, seenAtPress\.current\)\) await adoptLanded\(held\);/);
  assert.match(src, /if \(restored && landedOnLoad\) await adoptLanded\(restored\);/);
  // The pure rules below are the ones the screen runs.
  assert.match(src, /setDraft\(\(d\) => boxAfterLanded\(d, held\)\);/);
  assert.match(send, /const base = pressBaseline\(held, seenAtPress\.current, messages\);\s*const before = base\.seen;/);
  assert.match(send, /const next = heldAfterFailure\(held, body, replyTo, Date\.now\(\), base\.afterAt\);/);
  assert.match(send, /pending\.current = next;\s*seenAtPress\.current = before \? new Set\(before\) : null;/);
  assert.match(send, /await holdDraft\(userId, topicId, body, next\.at, replyTo, next\.afterAt \?\? null\);/);
  assert.doesNotMatch(send, /That did not send\./);
  assert.match(UNCHECKED_LINE, /not sent again/);
});

// Review round 46: a phone clock that is off, a restart, and the same words sent twice on purpose.
const MIN = 60_000;

test('with the messages on screen at the press, only a new one is the copy, whatever either clock says', () => {
  // The phone runs 3 minutes fast: the server dates the copy before held.at minus the margin. Still found.
  const fast = row({ id: 'new', createdAt: new Date(NOW - 3 * MIN).toISOString() });
  assert.equal(landedCopy([fast], held, ME, new Set(['old']))?.id, 'new');
  // An identical message already on screen is never taken for it, even dated after the press.
  assert.equal(landedCopy([row({ id: 'old', createdAt: new Date(NOW + MIN).toISOString() })], held, ME, new Set(['old'])), null);
});

test('after a restart, the thread baseline decides by the server\'s clock alone', () => {
  const after = { ...held, afterAt: new Date(NOW - 10 * MIN).toISOString() };
  // The copy, server-dated after the newest message the thread showed at the press: found even with the phone fast.
  assert.equal(landedCopy([row({ id: 'copy', createdAt: new Date(NOW - 9 * MIN).toISOString() })], after, ME, null)?.id, 'copy');
  // "ok" sent on purpose 30 seconds before the "ok" that failed: it was already in the thread, so it is not adopted.
  const okHeld = { body: 'ok', at: NOW, replyToId: null, afterAt: new Date(NOW - 20_000).toISOString() };
  const earlierOk = row({ id: 'm0', body: 'ok', createdAt: new Date(NOW - 30_000).toISOString() });
  assert.equal(landedCopy([earlierOk], okHeld, ME, null), null);
});

test('a reply restored after a restart is found under its target', () => {
  const reply = { body: 'Yes, agreed', at: NOW, replyToId: 'q7', afterAt: new Date(NOW - MIN).toISOString() };
  assert.equal(landedCopy([row({ id: 'r', body: 'Yes, agreed', replyToId: 'q7' })], reply, ME, null)?.id, 'r');
});

test('the press baseline: the ids and newest server time on screen, kept across retries', () => {
  const onScreen = [row({ id: 'a', createdAt: '2026-12-26T09:58:00.000Z' }), row({ id: 'b', createdAt: '2026-12-26T09:59:00.000Z' })];
  const first = pressBaseline(null, null, onScreen);
  assert.deepEqual([...(first.seen ?? [])].sort(), ['a', 'b']);
  assert.equal(first.afterAt, '2026-12-26T09:59:00.000Z');
  // A retry keeps the first press's, not what is on screen now.
  const kept = new Set(['a']);
  const again = pressBaseline({ ...held, afterAt: '2026-12-26T09:00:00.000Z' }, kept, [...onScreen, row({ id: 'c' })]);
  assert.equal(again.seen, kept);
  assert.equal(again.afterAt, '2026-12-26T09:00:00.000Z');
  // No thread loaded yet: nothing to compare against, so neither is claimed.
  assert.deepEqual(pressBaseline(null, null, null), { seen: null, afterAt: null });
});

test('the words held after a failure keep the first press\'s moment and baseline', () => {
  const first = heldAfterFailure(null, 'Hi', null, NOW, '2026-12-26T09:59:00.000Z');
  assert.deepEqual(first, { body: 'Hi', at: NOW, replyToId: null, afterAt: '2026-12-26T09:59:00.000Z' });
  const retry = heldAfterFailure(first, 'Hi', null, NOW + 3 * MIN, '2026-12-26T10:02:00.000Z');
  assert.equal(retry.at, NOW);
  assert.equal(retry.afterAt, '2026-12-26T09:59:00.000Z');
});

test('the box is emptied only if it still holds the words that landed', () => {
  assert.equal(boxAfterLanded('On my way ', held), '');
  assert.equal(boxAfterLanded('On my way, ten minutes', held), 'On my way, ten minutes');
});
