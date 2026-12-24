/**
 * Words typed on the phone survive a sign-in that ended, for the same person only (founder 2026-12-24).
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fillIfEmpty, forgetKeptText, freshUnlessEdited, keepText, readKeptText, setKeptTextOwner } from '@/lib/kept-text';
import { HOME, pathWithQuery, rememberWhereEnded, whereAfterSignIn } from '@/lib/return-after-sign-in';
import { readFileSync } from 'node:fs';

test('the same person signing in again gets their words back', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  keepText('topic:t1', 'half a message');
  setKeptTextOwner('u1');
  assert.equal(readKeptText('topic:t1'), 'half a message');
});

test('a different person signing in never reads what was typed', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  keepText('topic:t1', 'private words');
  setKeptTextOwner('u2');
  assert.equal(readKeptText('topic:t1'), '');
});

test('a chosen sign-out forgets everything', () => {
  setKeptTextOwner('u1');
  keepText('topic:t1', 'words');
  forgetKeptText();
  setKeptTextOwner('u1');
  assert.equal(readKeptText('topic:t1'), '');
});

test('an emptied box is forgotten', () => {
  forgetKeptText();
  setKeptTextOwner('u1');
  keepText('topic:t1', 'words');
  keepText('topic:t1', '   ');
  assert.equal(readKeptText('topic:t1'), '');
});

test('a session that ended on its own remembers the screen; the same person goes back to it', () => {
  const ended = rememberWhereEnded({ endedUnexpectedly: true, path: '/topic/t1', inAuthGroup: false, userId: 'u1' });
  assert.deepEqual(ended, { path: '/topic/t1', userId: 'u1' });
  assert.equal(whereAfterSignIn(ended, 'u1'), '/topic/t1');
});

test('anyone else goes home', () => {
  const ended = rememberWhereEnded({ endedUnexpectedly: true, path: '/topic/t1', inAuthGroup: false, userId: 'u1' });
  assert.equal(whereAfterSignIn(ended, 'u2'), HOME);
  assert.equal(whereAfterSignIn(null, 'u1'), HOME);
});

test('a chosen sign-out, a sign-in screen, or no known person remembers nothing', () => {
  assert.equal(rememberWhereEnded({ endedUnexpectedly: false, path: '/topic/t1', inAuthGroup: false, userId: 'u1' }), null);
  assert.equal(rememberWhereEnded({ endedUnexpectedly: true, path: '/sign-in', inAuthGroup: true, userId: 'u1' }), null);
  assert.equal(rememberWhereEnded({ endedUnexpectedly: true, path: '/topic/t1', inAuthGroup: false, userId: null }), null);
  assert.equal(rememberWhereEnded({ endedUnexpectedly: true, path: '/', inAuthGroup: false, userId: 'u1' }), null);
});

test('the screen comes back with its query, so a Coach opened for a session returns to that session', () => {
  assert.equal(pathWithQuery('/coach', { sessionId: 's1' }), '/coach?sessionId=s1');
  assert.equal(pathWithQuery('/coach', {}), '/coach');
  assert.equal(pathWithQuery('/coach', { a: ['1', '2'], b: '', c: undefined }), '/coach?a=1&a=2');
  const ended = rememberWhereEnded({ endedUnexpectedly: true, path: pathWithQuery('/coach', { sessionId: 's1' }), inAuthGroup: false, userId: 'u1' });
  assert.equal(whereAfterSignIn(ended, 'u1'), '/coach?sessionId=s1');
});

test('the Coach and Report a problem screens keep what was typed in them (supervisor round 19)', () => {
  const coach = readFileSync('src/app/(app)/coach.tsx', 'utf8');
  assert.match(coach, /useKeptText\(`coach:\$\{keptSlot\}:conversation`\)/);
  assert.match(coach, /useKeptText\(`coach:\$\{keptSlot\}:guidance`\)/);
  assert.match(coach, /setConversation\(\(c\) => freshUnlessEdited\(c, loaded, fresh\)\)/);
  assert.match(readFileSync('src/components/report-problem-page.tsx', 'utf8'), /useKeptText\(user \? `report-problem:note:\$\{user\.id\}` : null\)/);
  assert.match(readFileSync('src/app/_layout.tsx', 'utf8'), /path: pathWithQuery\(pathname, params\)/);
});

test('the Coach box takes a fresh transcript unless the rep edited the one it loaded (supervisor round 20)', () => {
  // Never touched: the recovered transcript (with the customer's side) replaces the one-sided copy.
  assert.equal(freshUnlessEdited('Rep: hi', 'Rep: hi', 'Rep: hi\nCustomer: hello'), 'Rep: hi\nCustomer: hello');
  // Edited by the rep: kept.
  assert.equal(freshUnlessEdited('Rep: hi (they sounded busy)', 'Rep: hi', 'Rep: hi\nCustomer: hello'), 'Rep: hi (they sounded busy)');
  // Empty: filled.
  assert.equal(freshUnlessEdited('', '', 'Rep: hi'), 'Rep: hi');
  assert.equal(freshUnlessEdited('  ', 'x', 'Rep: hi'), 'Rep: hi');
  // Pasted by the rep before anything loaded: kept.
  assert.equal(freshUnlessEdited('My own notes', '', 'Rep: hi'), 'My own notes');
});

test('Report a problem keeps the note per person, never on the signed-out screen, and lets it go once sent (cross-exam round 20)', () => {
  const page = readFileSync('src/components/report-problem-page.tsx', 'utf8');
  // The front door (src/app/(auth)/report-problem.tsx) mounts the same component with nobody signed in: a null key.
  assert.match(readFileSync('src/app/(auth)/report-problem.tsx', 'utf8'), /<ReportProblemPage \/>/);
  assert.match(page, /useKeptText\(user \? `report-problem:note:\$\{user\.id\}` : null\)/);
  assert.match(page, /if \(shared\.action === Share\.sharedAction\) setNote\(''\);/);
  // The hook hands out keptSetter, whose null key keeps nothing (tests/keptSetter.test.ts covers it by behavior).
  assert.match(readFileSync('src/hooks/use-kept-text.ts', 'utf8'), /keptSetter\(key, latest, setValue\)/);
  // One person's kept note is not another's.
  forgetKeptText();
  setKeptTextOwner('rep-a');
  keepText('report-problem:note:rep-a', 'Rep A: numbers keep changing');
  assert.equal(readKeptText('report-problem:note:rep-b'), '');
});

test('fillIfEmpty: a copy put into an empty box is recorded as the app\'s, so a fresher one replaces it (cross-exam round 21)', () => {
  forgetKeptText();
  setKeptTextOwner('rep-1');
  assert.equal(fillIfEmpty('', 'One-sided copy', 'coach:s9:loaded'), 'One-sided copy');
  assert.equal(readKeptText('coach:s9:loaded'), 'One-sided copy');
  assert.equal(freshUnlessEdited('One-sided copy', readKeptText('coach:s9:loaded'), 'Both sides'), 'Both sides');
});

test('fillIfEmpty: a box holding words is left alone and nothing is recorded; a null key records nothing', () => {
  forgetKeptText();
  setKeptTextOwner('rep-1');
  assert.equal(fillIfEmpty('Rep typed this', 'Stored copy', 'coach:s8:loaded'), 'Rep typed this');
  assert.equal(readKeptText('coach:s8:loaded'), '');
  assert.equal(fillIfEmpty('', 'Stored copy', null), 'Stored copy');
  assert.equal(readKeptText('coach:scratch:loaded'), '');
});
