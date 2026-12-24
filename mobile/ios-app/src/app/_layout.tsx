// NativeWind: the compiled stylesheet must be imported ONCE at the app entry or
// no className resolves and every screen renders unstyled.
import '@/global.css';

import { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Slot, useGlobalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_900Black,
} from '@expo-google-fonts/inter';

import { AuthProvider, useAuth } from '@/lib/auth-context';
import { PasscodeGate } from '@/components/passcode-gate';
import { installUncaughtHandlers, startCrashReporting } from '@/lib/crash-init';
import { forgetKeptText, setKeptTextOwner } from '@/lib/kept-text';
import { pathWithQuery, rememberWhereEnded, whereAfterSignIn, type EndedAt } from '@/lib/return-after-sign-in';

// Hold the native splash until the fonts are ready, so text never flashes in the
// system face and then reflows. Module scope: this must run before first paint.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Crash reporting, started before the app renders so a crash during the first
// paint is still caught. A no-op unless this build carries a DSN — see
// crash-init.ts. Deliberately NOT inside a component: an error thrown while the
// tree mounts is exactly the one worth having.
startCrashReporting();
// AFTER the line above, deliberately. When a DSN is set, Sentry.init installs
// its own global error handler, and this one chains to whatever is already
// there - so installing second means Sentry still receives the crash and the
// phone also keeps its own copy. Without this, an uncaught throw outside a
// render, and every unhandled promise rejection in a release build, left no
// trace at all: Report a problem showed an empty log after a real crash.
installUncaughtHandlers();

/**
 * The auth gate. A signed-out user is sent to (auth); a signed-in user is sent
 * into the app. While the session is being restored from encrypted storage we
 * render nothing over the splash, so the user never sees a flash of the wrong
 * screen.
 *
 * The gate is navigational only. It is not what grants access — every data call
 * is authorized server-side by Row-Level Security or the Bearer token, so the
 * surface and the substance agree rather than the screen being the permission.
 */
function AuthGate() {
  const { status, user, endedUnexpectedly } = useAuth();
  const segments = useSegments();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const router = useRouter();
  // A sign-in that ended on its own sends the person to sign in and unmounts the screen they were on. The screen is
  // remembered here and the words typed on it in kept-text.ts, so the same person signing in again goes back to both
  // (founder 2026-12-24). Read at the moment it ends: the sign-in screen acknowledges the ending as it opens.
  const prevStatus = useRef(status);
  const lastUser = useRef<string | null>(null);
  const endedAt = useRef<EndedAt>(null);

  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (status === 'signedIn' && user?.id) {
      setKeptTextOwner(user.id);
      lastUser.current = user.id;
    }
    if (status === 'signedOut' && (was === 'signedIn' || was === 'needsCode')) {
      if (endedUnexpectedly) {
        endedAt.current = rememberWhereEnded({
          endedUnexpectedly,
          // With its query, so a screen opened for one session returns to that session (supervisor round 19).
          path: pathWithQuery(pathname, params),
          inAuthGroup: segments[0] === '(auth)',
          userId: lastUser.current,
        });
      } else {
        // Chosen: the next person on this phone must not inherit the screen or the words.
        endedAt.current = null;
        forgetKeptText();
      }
    }
  }, [status, user?.id, endedUnexpectedly, pathname, params, segments]);

  useEffect(() => {
    if (status === 'loading') return;
    const inAuthGroup = segments[0] === '(auth)';
    const screen = (segments as string[])[1];
    if (status === 'signedOut' && (!inAuthGroup || screen === 'sign-in-code')) {
      router.replace('/(auth)/sign-in');
    } else if (status === 'needsCode' && !(inAuthGroup && (screen === 'sign-in-code' || screen === 'report-problem'))) {
      // Signed in, but the database won't serve this session until it passes a sign-in code (lib/sign-in-code.ts).
      // Report a problem stays reachable, as it is for anyone stuck at the front door.
      router.replace('/(auth)/sign-in-code');
    } else if (status === 'signedIn' && inAuthGroup) {
      // '/(app)/(tabs)', NOT '/(app)/index'. `(app)` is a group, so its index route IS
      // the path — and because a sibling [id] route exists, "/(app)/index" matches
      // the DYNAMIC route with id="index". It typechecks (it fits `/(app)/${string}`)
      // and then sends every rep who signs in straight into the session screen
      // looking for a session called "index". Seen on a real device, not in a test.
      const to = whereAfterSignIn(endedAt.current, user?.id ?? null);
      endedAt.current = null;
      router.replace(to as Parameters<typeof router.replace>[0]);
    }
  }, [status, segments, router, user?.id]);

  return <Slot />;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_900Black,
  });

  // Hide the splash on first real layout rather than on a timer — a fixed delay
  // is either too short (flash) or too long (dead air).
  const onLayout = useCallback(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, fontError]);

  // A font that fails to load is not a reason to trap the user behind the splash
  // forever: fall through to the system face. Render nothing only while genuinely
  // still loading.
  if (!fontsLoaded && !fontError) return null;

  return (
    /**
     * GestureHandlerRootView WRAPS EVERYTHING, and it is not optional.
     *
     * Any `GestureDetector` in the tree throws at render without an ancestor of
     * this type — not a warning, a thrown Error and a red screen. The two-page
     * swipe on Today's Metrics uses one, so that screen crashed on a real
     * device while every check on a laptop stayed green: the typecheck passes,
     * the lint passes, 977 unit tests pass, and none of them mount a component.
     *
     * Found by the owner on check 23 of the device pass, at 09:23 on the first
     * morning anything had actually been run. It is the exact class of defect
     * the runtime gate exists for and the exact reason a green board is not a
     * working app.
     *
     * It must sit ABOVE SafeAreaProvider and the router, because the detector
     * looks for it by context from wherever it happens to be mounted, and any
     * screen may grow a gesture later.
     */
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <View className="flex-1 bg-background" onLayout={onLayout}>
        {/* The status bar paints outside the React tree, so it takes a value,
            not a class. "light" is the CONTENT colour, for our matte-black ground. */}
        <StatusBar style="light" />
        {/* Outside AuthProvider on purpose: a phone with no passcode is stopped before sign-in too (F30.9). */}
        <PasscodeGate>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
        </PasscodeGate>
      </View>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Route-level error boundary for the WHOLE app. expo-router renders the nearest
 * exported ErrorBoundary when a screen throws during render, so a crash in any
 * screen shows a human failure surface instead of a red box or a white screen.
 */
export { ErrorBoundary } from '@/components/error-boundary';

// Resolve the first route to a known one, so a deep link that misses falls to
// +not-found rather than an empty stack.
export const unstable_settings = {
  initialRouteName: '(app)',
};
