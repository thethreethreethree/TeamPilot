/**
 * Cross-exam round 21: the Coach box after an app relaunch. coach.tsx runs two loads on mount for a session:
 * the stored answer (readAnswer, AsyncStorage: on the phone, answers in milliseconds) fills an EMPTY box with the
 * conversation it answered (coach.tsx:197), and the transcript (getTranscript, network) arrives later and goes through
 * freshUnlessEdited with `loaded` read from memory (coach.tsx:147-150). After a relaunch memory is empty, so the
 * restored one-sided copy reads as "edited by the rep" and the recovered transcript never reaches the Coach: the exact
 * failure supervisor round 20 fixed, back by another door. Before this batch the transcript always replaced it.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fillIfEmpty, forgetKeptText, freshUnlessEdited, keepText, readKeptText, setKeptTextOwner } from '@/lib/kept-text';

test('a stored one-sided copy restored after a relaunch gives way to the recovered transcript', () => {
  const ONE_SIDED = 'Me: hi, is now a good time?';
  const RECOVERED = 'Me: hi, is now a good time?\nCustomer: not really, call me Friday';
  // The app was killed and opened again: nothing is kept in memory.
  forgetKeptText();
  setKeptTextOwner('rep-1');
  const key = 'coach:s1:conversation';
  const loadedKey = 'coach:s1:loaded';
  // useKeptText(`coach:${keptSlot}:conversation`) starts from memory: empty.
  let conversation = readKeptText(key);
  // 1. The stored answer lands first (coach.tsx:197): setConversation((c) => c || stored.conversation).
  // coach.tsx now fills the empty box through fillIfEmpty, which records the restored copy as the app's.
  conversation = fillIfEmpty(conversation, ONE_SIDED, loadedKey);
  keepText(key, conversation);
  // 2. The transcript lands (coach.tsx:147-150).
  const loaded = readKeptText(loadedKey);
  keepText(loadedKey, RECOVERED);
  conversation = freshUnlessEdited(conversation, loaded, RECOVERED);
  // The rep never touched the box: the Coach must read the conversation with the customer's side.
  assert.equal(conversation, RECOVERED);
});
