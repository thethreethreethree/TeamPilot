/**
 * What the lock screen and CarPlay's Now Playing say about a call being listened to (Gong F30.8). Only what the call
 * screen already shows the person: the call's name and its date — never transcript words, since a lock screen is
 * readable by anyone holding the phone.
 */
import type { AudioLockScreenOptions } from 'expo-audio';

export type NowPlaying = { title: string; artist: string };

export function nowPlayingFor(
  call: { clientLabel: string | null; startedAt: string | null },
  dateText: (iso: string) => string,
): NowPlaying {
  const title = call.clientLabel?.trim() || 'A call';
  const when = call.startedAt ? dateText(call.startedAt) : '';
  return { title, artist: when ? `Elostate Coach · ${when}` : 'Elostate Coach' };
}

/** Skip buttons in place of next/previous track: a call is one long recording, and the player skips 15 s either way. */
export const LOCK_SCREEN_OPTIONS: AudioLockScreenOptions = { showSeekForward: true, showSeekBackward: true };
