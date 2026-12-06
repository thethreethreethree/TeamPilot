/**
 * The passcode gate (Gong F30.9). Wraps the whole app, sign-in included: on a phone with no passcode, nothing of the
 * app renders — only a screen that says why and how to fix it. The rule itself is in lib/device-lock.ts.
 *
 * Re-checked every time the app comes back to the foreground, so a rep who goes to Settings, turns a passcode on and
 * switches back is let straight in — and a phone whose passcode is turned off while the app is open is stopped the
 * next time it's opened.
 *
 * Until the first check answers (a few milliseconds) it renders nothing over the app's dark ground, so the app never
 * flashes open and then closes.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as LocalAuthentication from 'expo-local-authentication';

import { blocksApp, deviceLockVerdict, type DeviceLockVerdict } from '@/lib/device-lock';

async function readVerdict(): Promise<DeviceLockVerdict> {
  try {
    return deviceLockVerdict(await LocalAuthentication.getEnrolledLevelAsync());
  } catch {
    return 'unknown';
  }
}

export function PasscodeGate({ children }: { children: ReactNode }) {
  const [verdict, setVerdict] = useState<DeviceLockVerdict | null>(null);

  const check = useCallback(() => {
    readVerdict().then(setVerdict);
  }, []);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  if (verdict === null) return null;
  if (!blocksApp(verdict)) return <>{children}</>;

  return (
    <SafeAreaView className="flex-1 bg-background px-5">
      <View className="flex-1 items-start justify-center gap-3">
        <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">
          Passcode needed
        </Text>

        <Text accessibilityRole="header" className="font-heading text-xl text-foreground">
          Set a passcode on this iPhone to use Elostate Coach
        </Text>

        <Text className="font-body text-base leading-relaxed text-muted-foreground">
          The app holds your customers&rsquo; calls, so it only runs on a phone that locks. Open Settings, then Face ID &amp;
          Passcode, and turn a passcode on. Come back here and the app opens.
        </Text>

        {/* openSettings() is the public API (it opens this app's page in Settings; the rep goes back one level to
            Face ID & Passcode). The private "App-Prefs:" scheme would land on the right page but gets an app
            rejected in App Review. */}
        <Pressable
          onPress={() => {
            Linking.openSettings().catch(() => {});
          }}
          accessibilityRole="button"
          accessibilityLabel="Open Settings"
          className="mt-2 min-h-7 justify-center rounded-md bg-primary px-5 active:bg-primary-pressed"
        >
          <Text className="font-strong text-base text-primary-foreground">Open Settings</Text>
        </Pressable>

        <Pressable
          onPress={check}
          accessibilityRole="button"
          accessibilityLabel="Check again"
          className="min-h-7 justify-center px-1"
        >
          <Text className="font-strong text-base text-primary">I&rsquo;ve set one — check again</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
