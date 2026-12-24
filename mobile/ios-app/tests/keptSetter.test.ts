/**
 * Cross-exam round 21 (converted from its web test): a message sent after its screen closed is not offered again. The
 * topic screen queues setMessages, then setDraft(''); once the screen has gone, React may never run a queued state
 * updater, so a setter that kept the words inside the updater left the sent words kept. keptSetter keeps them as it is
 * called, whatever React does with the screen.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { forgetKeptText, keepText, keptSetter, readKeptText, setKeptTextOwner } from '@/lib/kept-text';

test('clearing the box after the screen has gone forgets the kept words', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  keepText('topic:t1', 'See you at 3');
  const latest = { current: readKeptText('topic:t1') };
  // The screen has gone: showing the words does nothing any more.
  const set = keptSetter('topic:t1', latest, () => {});
  set('');
  assert.equal(readKeptText('topic:t1'), '');
});

test('a change built from the previous words keeps the result, and shows it', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  const shown: string[] = [];
  const latest = { current: 'Hi' };
  const set = keptSetter('topic:t2', latest, (v) => shown.push(v));
  set((prev) => `${prev} there`);
  set((prev) => `${prev}!`);
  assert.equal(readKeptText('topic:t2'), 'Hi there!');
  assert.deepEqual(shown, ['Hi there', 'Hi there!']);
});

test('a null key keeps nothing but still shows the words', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  const shown: string[] = [];
  const set = keptSetter(null, { current: '' }, (v) => shown.push(v));
  set('Draft');
  assert.deepEqual(shown, ['Draft']);
});
