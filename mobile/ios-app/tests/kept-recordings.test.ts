/**
 * The phone's own copy of sent recordings (founder picker 2026-12-08, "Keep 90 days").
 *
 * Guarded: a sent recording is kept, playable, for 90 days from when it was recorded and then removed; a copy that
 * cannot be kept never fails the send; sign-out removes every copy (reps share phones); one rep never sees another's.
 *
 *   npm test
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import * as FS from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  KEEP_DAYS,
  clearAllKept,
  deleteKept,
  keepSentRecording,
  keptCopyForSession,
  listKept,
} from '@/lib/audio/kept-recordings';
import type { PendingRecording } from '@/lib/audio/recording-store';

const files = () => (FS as unknown as { __files(): Map<string, string> }).__files();
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-08T12:00:00Z');

function recording(clientId: string, recordedAt = new Date(NOW - DAY).toISOString(), kind?: 'pitch'): PendingRecording {
  const dir = new FS.Directory(FS.Paths.document, 'recordings');
  dir.create({ intermediates: true });
  const f = new FS.File(dir, `${clientId}.m4a`);
  f.write('audio');
  return {
    clientId, fileUri: f.uri, sizeBytes: 5, durationMs: 60_000, mimeType: 'audio/m4a', recordedAt, status: 'uploaded',
    sessionId: null, label: 'Mrs Diaz', territory: null, approach: null, offer: null, outcome: null, dealValue: null,
    lastError: null, attempts: 1, ...(kind ? { kind } : {}),
  } as PendingRecording;
}

beforeEach(() => {
  (FS as unknown as { __reset(): void }).__reset();
  (AsyncStorage as unknown as { __reset(): void }).__reset();
});

test('a sent recording moves into the rep\'s kept copies and plays from there', async () => {
  const rec = recording('r1');
  assert.equal(await keepSentRecording('rep-1', rec, 'sess-1', NOW), true);
  assert.equal(new FS.File(rec.fileUri).exists, false, 'the queue file should have moved, not been copied');
  const kept = await listKept('rep-1', NOW);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]!.sessionId, 'sess-1');
  assert.ok(new FS.File(kept[0]!.fileUri).exists, 'the kept file is not on the phone');
  assert.equal(await keptCopyForSession('rep-1', 'sess-1', NOW), kept[0]!.fileUri);
});

test(`kept for ${KEEP_DAYS} days from when it was recorded, then removed with its file`, async () => {
  await keepSentRecording('rep-1', recording('r1', new Date(NOW - 80 * DAY).toISOString()), null, NOW);
  const [k] = await listKept('rep-1', NOW);
  assert.ok(k, 'an 80-day-old recording should still be kept');
  assert.deepEqual(await listKept('rep-1', NOW + 11 * DAY), [], 'a 91-day-old copy was still listed');
  assert.equal(new FS.File(k!.fileUri).exists, false, 'the expired file was left on the phone');
});

test('a recording already past the window is not kept, and its file goes as before', async () => {
  const rec = recording('old', new Date(NOW - 100 * DAY).toISOString());
  assert.equal(await keepSentRecording('rep-1', rec, null, NOW), false);
  assert.equal(new FS.File(rec.fileUri).exists, false);
  assert.deepEqual(await listKept('rep-1', NOW), []);
});

test('a missing file is not kept and never throws', async () => {
  const rec = recording('gone');
  new FS.File(rec.fileUri).delete();
  assert.equal(await keepSentRecording('rep-1', rec, null, NOW), false);
});

test('sign-out removes every kept copy of that rep, and only theirs', async () => {
  await keepSentRecording('rep-1', recording('a'), 'sess-a', NOW);
  await keepSentRecording('rep-2', recording('b'), 'sess-b', NOW);
  await clearAllKept('rep-1');
  assert.deepEqual(await listKept('rep-1', NOW), []);
  assert.equal([...files().keys()].some((k) => k.includes('/kept-recordings/rep-1/')), false, 'a file survived sign-out');
  assert.equal((await listKept('rep-2', NOW)).length, 1, "another rep's copy was removed");
  assert.equal(await keptCopyForSession('rep-2', 'sess-a', NOW), null, "a rep found another rep's call");
});

test('the rep can delete one copy; the rest stay', async () => {
  await keepSentRecording('rep-1', recording('a'), null, NOW);
  await keepSentRecording('rep-1', recording('b', undefined, 'pitch'), null, NOW);
  await deleteKept('rep-1', 'a');
  const left = await listKept('rep-1', NOW);
  assert.deepEqual(left.map((k) => [k.clientId, k.kind]), [['b', 'pitch']]);
});

test('the real sign-out sweep removes the kept copies', async () => {
  await keepSentRecording('rep-1', recording('a'), 'sess-a', NOW);
  const { sweepDeviceCopies } = await import('@/lib/sign-out-flow');
  await sweepDeviceCopies('rep-1');
  assert.deepEqual(await listKept('rep-1', NOW), []);
});

test('a live read with no audio on the server removes the phone copy (erasure follows)', async () => {
  const { forgetKeptForSession } = await import('@/lib/audio/kept-recordings');
  await keepSentRecording('rep-1', recording('a'), 'sess-a', NOW);
  await keepSentRecording('rep-1', recording('b'), 'sess-b', NOW);
  await forgetKeptForSession('rep-1', 'sess-a');
  assert.deepEqual((await listKept('rep-1', NOW)).map((k) => k.sessionId), ['sess-b']);
});
