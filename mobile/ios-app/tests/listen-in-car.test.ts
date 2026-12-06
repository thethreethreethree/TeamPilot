/**
 * Listening to a call on the lock screen and in the car (Gong F30.8). Pinned: the listening mode never takes the
 * microphone, keeps playing in the background, and uses the interruption mode lock-screen controls require; the lock
 * screen names only the call and its date; the player gives back the session it took; the pre-send preview is unchanged.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LISTEN_AUDIO_MODE } from '@/lib/audio/audio-modes';
import { LOCK_SCREEN_OPTIONS, nowPlayingFor } from '@/lib/audio/now-playing';

test('the listening mode plays on, on silent and locked, without the microphone', () => {
  assert.equal(LISTEN_AUDIO_MODE.allowsRecording, false);
  assert.equal(LISTEN_AUDIO_MODE.shouldPlayInBackground, true);
  assert.equal(LISTEN_AUDIO_MODE.playsInSilentMode, true);
  assert.equal(LISTEN_AUDIO_MODE.interruptionMode, 'doNotMix');
  assert.deepEqual(LOCK_SCREEN_OPTIONS, { showSeekForward: true, showSeekBackward: true });
});

test('the lock screen names the call and its date, nothing more', () => {
  const d = (iso: string) => `day(${iso.slice(0, 10)})`;
  assert.deepEqual(nowPlayingFor({ clientLabel: ' Acme renewal ', startedAt: '2026-12-05T10:00:00Z' }, d), {
    title: 'Acme renewal',
    artist: 'Elostate Coach · day(2026-12-05)',
  });
  assert.deepEqual(nowPlayingFor({ clientLabel: '  ', startedAt: null }, d), { title: 'A call', artist: 'Elostate Coach' });
});

test('the player takes the lock screen only for a call, and gives back what it took', () => {
  const player = readFileSync(new URL('../src/components/recording-player.tsx', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('../src/app/(app)/[id].tsx', import.meta.url), 'utf8');
  const recordings = readFileSync(new URL('../src/app/(app)/recordings.tsx', import.meta.url), 'utf8');
  assert.match(player, /if \(nowPlaying && !claimed\.current\)/);
  assert.match(player, /setActiveForLockScreen\(true,/);
  assert.match(player, /if \(claimed\.current\) \{\s*try \{\s*player\.clearLockScreenControls\(\)/);
  assert.match(player, /setAudioModeAsync\(RELEASED_AUDIO_MODE\)/);
  assert.match(screen, /<RecordingPlayer fileUri=\{uri\} nowPlaying=\{nowPlaying\} \/>/);
  // The pre-send preview on Recordings is a plain foreground player: no lock screen for an unsent recording.
  assert.match(recordings, /<RecordingPlayer fileUri=\{rec\.fileUri\} \/>/);
});
