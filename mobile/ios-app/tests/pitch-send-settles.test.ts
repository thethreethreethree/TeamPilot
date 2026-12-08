/**
 * A sent door pitch is settled on the phone (2026-12-08).
 *
 * The bug: on success nothing marked the pitch sent, so every sweep uploaded the same audio again (the route
 * de-duplicates, leaving an unreferenced file each time) and the phone kept calling it "waiting". Now success marks
 * it sent, keeps the phone copy, and takes it off the queue — in that order; a failed send touches none of them.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendPitchRecording, type PitchSendDeps } from '@/lib/doors/pitch-send';
import type { PendingRecording } from '@/lib/audio/recording-store';

const REC = {
  clientId: 'p1', fileUri: 'file:///documents/recordings/p1.m4a', sizeBytes: 50_000, durationMs: 60_000, mimeType: 'audio/m4a',
  recordedAt: '2026-12-08T10:00:00Z', status: 'pending', sessionId: null, label: null, territory: null, approach: null,
  offer: null, outcome: null, dealValue: null, lastError: null, attempts: 0, kind: 'pitch', pitchOutcome: 'sold',
  pitchLocalDate: '2026-12-08',
} as unknown as PendingRecording;

function deps(sendOk: boolean) {
  const order: string[] = [];
  const d: PitchSendDeps = {
    send: (async () => (order.push('send'), sendOk ? { ok: true } : { ok: false, reason: 'failed', message: 'x' })) as unknown as PitchSendDeps['send'],
    update: (async (_u: string, _c: string, patch: { status?: string }) => { order.push(`update:${patch.status}`); }) as unknown as PitchSendDeps['update'],
    keepCopy: (async () => (order.push('keepCopy'), true)) as PitchSendDeps['keepCopy'],
    remove: (async () => { order.push('remove'); }) as PitchSendDeps['remove'],
  };
  return { d, order };
}

test('a sent pitch is marked sent, kept on the phone, then taken off the queue', async () => {
  const { d, order } = deps(true);
  const out = await sendPitchRecording(REC, { clientLabel: '' }, 'rep-1', d);
  assert.equal(out.ok, true);
  assert.deepEqual(order, ['send', 'update:uploaded', 'keepCopy', 'remove']);
});

test('a failed pitch stays queued, untouched', async () => {
  const { d, order } = deps(false);
  const out = await sendPitchRecording(REC, { clientLabel: '' }, 'rep-1', d);
  assert.equal(out.ok, false);
  assert.deepEqual(order, ['send']);
});
