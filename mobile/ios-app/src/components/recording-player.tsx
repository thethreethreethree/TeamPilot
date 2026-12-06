/**
 * Listening to a recording before it is sent.
 *
 * WHY IT EARNS ITS PLACE. Everything else in the recording path can be verified
 * by looking at a number — the size, the duration, the fact a file exists. None
 * of those tell a rep that the microphone was against a coat, or that the phone
 * was face-down on a table and caught nothing but a hum. A recording like that
 * currently uploads, transcribes into nothing, and produces a session with an
 * empty transcript that nobody can explain. Thirty seconds of listening prevents
 * that, and it is the only check that can.
 *
 * THE SCRUBBER IS BUTTONS, NOT A SLIDER. A drag target on a list row competes
 * with the list's own scroll, and a thin slider is a hard thing to hit at 44pt
 * with one hand in a van. Two skip controls and a readable clock do the same job
 * and stay reachable — and they read correctly to a screen reader, which a
 * bare slider does not.
 *
 * IT RELEASES THE PLAYER ON UNMOUNT. An audio player left alive holds the audio
 * session, which on iOS means the NEXT recording starts at a reduced level or
 * refuses outright. That is a bug the rep would experience as "the app sometimes
 * records silence", one screen away from where it was caused.
 */
import { useEffect, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import { audio } from '@/lib/audio/module';
import { LISTEN_AUDIO_MODE, RELEASED_AUDIO_MODE } from '@/lib/audio/audio-modes';
import { LOCK_SCREEN_OPTIONS, type NowPlaying } from '@/lib/audio/now-playing';
import { useLargeText } from '@/lib/use-large-text';

/** mm:ss — a call is minutes long, so hours would be noise. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const SKIP_SECONDS = 15;

/**
 * `nowPlaying` — a call the server holds, listened to like any audio (Gong F30.8): it keeps playing when the phone
 * locks, and the lock screen and CarPlay's Now Playing show its name with play/pause and 15-second skips. Only given
 * for a call on the call screen; the pre-send preview on Recordings stays a plain foreground player.
 */
export function RecordingPlayer({ fileUri, nowPlaying }: { fileUri: string; nowPlaying?: NowPlaying }) {
  const stacked = useLargeText();
  // Guarded by the caller, which only mounts this when the module loaded. The
  // non-null assertion is safe for the same reason the recorder's is.
  const player = audio!.useAudioPlayer(fileUri);
  const status = audio!.useAudioPlayerStatus(player);
  // Whether this player took the lock screen and the listening mode, so unmounting gives back exactly what it took.
  const claimed = useRef(false);

  // Hand the audio session back. Without this the next recording is quiet or
  // fails, and nothing on the recorder screen would explain why.
  useEffect(() => {
    return () => {
      if (claimed.current) {
        try {
          player.clearLockScreenControls();
        } catch {
          /* already gone */
        }
        audio?.setAudioModeAsync(RELEASED_AUDIO_MODE).catch(() => {});
      }
      try {
        player.remove();
      } catch {
        /* already gone */
      }
    };
  }, [player]);

  /** Play; a call being listened to first takes the listening mode and the lock screen (once). */
  const play = async () => {
    if (nowPlaying && !claimed.current) {
      try {
        await audio!.setAudioModeAsync(LISTEN_AUDIO_MODE);
        player.setActiveForLockScreen(true, { title: nowPlaying.title, artist: nowPlaying.artist }, LOCK_SCREEN_OPTIONS);
        claimed.current = true;
      } catch {
        // Lock-screen controls are a convenience: if the OS refuses them, the call still plays in the app.
      }
    }
    player.play();
  };

  const duration = status.duration || 0;
  const position = status.currentTime || 0;
  const playing = status.playing === true;

  const seekBy = (delta: number) => {
    const next = Math.min(Math.max(0, position + delta), Math.max(0, duration));
    player.seekTo(next).catch(() => {
      /* a seek past the end is not worth an error */
    });
  };

  return (
    <View className="mt-4 rounded-md border border-border-control px-3 py-3">
      {/* Neither side can shrink, so at an accessibility text size the wide-
          tracked label pushes the timer off the right edge — and the timer is
          the one thing a rep is actually watching while they scrub. Stacked
          above the threshold, both stay on screen. */}
      <View className={stacked ? 'gap-0.5' : 'flex-row items-center justify-between'}>
        <Text className="font-emphasis text-xs uppercase tracking-widest text-muted-foreground">
          {nowPlaying ? 'Listen' : 'Listen first'}
        </Text>
        <Text
          accessibilityLabel={`${clock(position)} of ${clock(duration)}`}
          className="font-body text-sm tabular-nums text-muted-foreground"
        >
          {clock(position)} / {clock(duration)}
        </Text>
      </View>

      <View className="mt-3 flex-row items-center gap-2">
        <Pressable
          onPress={() => seekBy(-SKIP_SECONDS)}
          accessibilityRole="button"
          accessibilityLabel={`Back ${SKIP_SECONDS} seconds`}
          hitSlop={8}
          className="min-h-7 flex-1 items-center justify-center rounded-md border border-border-control py-3 active:opacity-70"
        >
          <Text className="font-emphasis text-base text-foreground">−{SKIP_SECONDS}s</Text>
        </Pressable>

        <Pressable
          onPress={() => (playing ? player.pause() : void play())}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play this recording'}
          className="min-h-7 flex-1 items-center justify-center rounded-md border border-border-control py-3 active:opacity-70"
        >
          <Text className="font-strong text-base text-foreground">
            {playing ? 'Pause' : 'Play'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => seekBy(SKIP_SECONDS)}
          accessibilityRole="button"
          accessibilityLabel={`Forward ${SKIP_SECONDS} seconds`}
          hitSlop={8}
          className="min-h-7 flex-1 items-center justify-center rounded-md border border-border-control py-3 active:opacity-70"
        >
          <Text className="font-emphasis text-base text-foreground">+{SKIP_SECONDS}s</Text>
        </Pressable>
      </View>

      {/* Progress as a bar, but never as the ONLY signal — the clock above says
          the same thing in words a screen reader can read. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        className="mt-3 h-1 overflow-hidden rounded-full bg-border"
      >
        <View
          className="h-full bg-primary"
          style={{ width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%` }}
        />
      </View>
    </View>
  );
}
