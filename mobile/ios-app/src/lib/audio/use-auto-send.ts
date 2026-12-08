/**
 * When auto-send actually runs.
 *
 * Three triggers, and each one is a real moment rather than a timer:
 *
 *   1. THE CONNECTION COMES BACK. The whole point — a rep drives out of a dead
 *      zone and the phone catches up without being asked.
 *   2. THE APP RETURNS TO THE FOREGROUND. A rep who recorded, locked the phone,
 *      and re-opened it an hour later has had signal the whole time and no event
 *      to act on.
 *   3. ONCE ON MOUNT. Covers a cold launch with signal already present.
 *
 * AND, SINCE 2026-12-08, A TIMER WHILE THE APP IS OPEN AND ONLINE. The note here
 * said "no polling timer" because the three triggers covered every case. They do
 * not: a rep who records with the app open and signal present gets no event at
 * all - the connection never changed and the app never left the foreground - so
 * the recording sat until the next launch. A tester's phone showed 35 waiting.
 * The timer runs only in the foreground (iOS suspends JS timers in a pocket), only
 * online, and a sweep with nothing to send is one storage read. Saving a
 * recording also sweeps at once (record.tsx). `runAutoSend` holds its own
 * cooldown, so triggers that coincide still do one sweep.
 *
 * This hook renders nothing and returns nothing. It is mounted once, high in the
 * tree, because sending should not stop just because the rep navigated away from
 * the recordings screen — that would put us back to depending on them being on
 * the right screen at the right moment.
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useOnline, isOffline } from '@/lib/use-online';
import { runAutoSend } from './auto-send';

/** How often an open, online app looks for anything left to send. Above runAutoSend's cooldown. */
export const FOREGROUND_SWEEP_MS = 90_000;

export function useAutoSend(userId: string | null): void {
  const online = useOnline();
  const offline = isOffline(online);
  // Read inside callbacks that outlive the render they were created in — the
  // foreground listener below is registered once and would otherwise close over
  // whoever was signed in at mount.
  //
  // Kept up to date in an effect rather than during render. Writing to a ref
  // while rendering is an impure render, and React may render a component twice.
  // This effect is declared FIRST, so it has already run by the time either
  // sweep below can fire.
  const userRef = useRef(userId);
  useEffect(() => {
    userRef.current = userId;
  }, [userId]);

  const sweep = () => {
    const id = userRef.current;
    if (!id) return;
    // Deliberately not awaited: nothing on screen waits for this, and a failure
    // is recorded against the recording itself rather than surfaced here.
    runAutoSend(id).catch(() => {
      /* the recording keeps its own error; this is a background sweep */
    });
  };

  // 1 + 3: on mount, and every time the connection comes back.
  useEffect(() => {
    if (offline) return;
    sweep();
  }, [offline, userId]);

  // 2: returning to the foreground.
  useEffect(() => {
    if (offline) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') sweep();
    }, FOREGROUND_SWEEP_MS);
    return () => clearInterval(timer);
  }, [offline]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') sweep();
    });
    return () => sub.remove();
  }, []);
}
