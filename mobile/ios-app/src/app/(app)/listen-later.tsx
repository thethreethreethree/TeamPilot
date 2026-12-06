/**
 * Listen later — the calls you saved to hear when you have a moment (Gong F30.7 "listen-later" on the phone).
 *
 * The same folder as the website's one-tap "Listen later" (lib/listen-later.ts), so a call saved on either shows here.
 * Tapping a call opens the app's call screen, which already plays the recording and shows the transcript under the
 * call's own access rules. Remove takes the call out of the folder (the library records the removal; nothing is deleted).
 *
 * A failed read says so and offers a retry; it is never shown as an empty list.
 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';

import { coachGet, coachPost } from '@/lib/coach-api';
import { humanError } from '@/lib/error-message';
import { shortDate } from '@/lib/format';
import {
  isLibraryReply,
  itemsForSession,
  LIBRARY_MINE_PATH,
  LIBRARY_PATH,
  listenLaterItems,
  removeBody,
  type LibraryItem,
} from '@/lib/listen-later';
import { C } from '@/lib/theme';

type Phase = 'loading' | 'ready' | 'unavailable' | 'error';

export default function ListenLaterScreen() {
  const router = useRouter();
  const [all, setAll] = useState<LibraryItem[]>([]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{
    sessionId: string;
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await coachGet<unknown>(LIBRARY_MINE_PATH);
      if (!isLibraryReply(d)) throw new Error('incomplete');
      if (!d.available) {
        setPhase('unavailable');
        return;
      }
      setAll(d.items);
      setPhase('ready');
      setError(null);
    } catch (e) {
      setError(humanError(e, 'Couldn’t load your saved calls. Try again when you have signal.'));
      setPhase('error');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const remove = async (sessionId: string) => {
    setBusy(sessionId);
    setRowError(null);
    try {
      for (const i of itemsForSession(all, sessionId).filter((x) => x.canRemove)) {
        await coachPost(LIBRARY_PATH, removeBody(i.id));
      }
      await load();
    } catch (e) {
      setRowError({
        sessionId,
        text: humanError(e, 'Couldn’t remove it. Try again.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const list = listenLaterItems(all);

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <ScrollView
        contentContainerClassName="px-4 pb-10 pt-4"
        className="flex-1"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              try {
                await load();
              } finally {
                setRefreshing(false);
              }
            }}
            tintColor={C['muted-foreground']}
          />
        }
      >
        <Text accessibilityRole="header" className="font-heading text-xl text-foreground">
          Calls saved to hear later
        </Text>
        <Text className="mt-1 font-body text-xs text-muted-foreground">
          The same list as “Listen later” on the website. Save a call from Pulse or from a call on the website.
        </Text>

        {phase === 'loading' ? (
          <View className="items-start gap-3 py-6">
            <ActivityIndicator color={C['muted-foreground']} />
            <Text className="font-body text-base text-muted-foreground">Reading your library…</Text>
          </View>
        ) : phase === 'unavailable' ? (
          <Text className="mt-4 font-body text-base text-foreground">
            The call library isn’t switched on for your company yet.
          </Text>
        ) : phase === 'error' ? (
          <View accessibilityRole="alert" className="mt-4 gap-3">
            <Text className="font-body text-base text-foreground">{error}</Text>
            <Pressable
              onPress={() => {
                setPhase('loading');
                void load();
              }}
              accessibilityRole="button"
              className="min-h-7 self-start justify-center rounded-md bg-primary px-5 active:bg-primary-pressed"
            >
              <Text className="font-strong text-base text-primary-foreground">Try again</Text>
            </Pressable>
          </View>
        ) : list.length === 0 ? (
          <Text className="mt-4 font-body text-base text-muted-foreground">Nothing saved yet.</Text>
        ) : (
          <View className="mt-4 gap-3">
            {list.map((i) => {
              const title = i.callLabel?.trim() || 'A call';
              const byline = [i.repName?.trim(), i.callStartedAt ? shortDate(i.callStartedAt) : null].filter(Boolean).join(' · ');
              const removable = itemsForSession(all, i.sessionId).some((x) => x.canRemove);
              return (
                <View key={i.sessionId} className="rounded-md border border-border bg-surface p-3">
                  <Pressable
                    disabled={!i.canOpenCall}
                    onPress={() =>
                      router.push({
                        pathname: '/(app)/[id]',
                        params: { id: i.sessionId },
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${title}${byline ? `, ${byline}` : ''}. ${i.canOpenCall ? 'Open the call.' : 'You can no longer open this call.'}`}
                  >
                    <Text className="font-strong text-base text-foreground" numberOfLines={1}>
                      {title}
                    </Text>
                    {byline ? <Text className="mt-0.5 font-body text-xs text-muted-foreground">{byline}</Text> : null}
                    {i.note ? <Text className="mt-1.5 font-body text-sm text-foreground">{i.note}</Text> : null}
                    {!i.canOpenCall ? (
                      <Text className="mt-1.5 font-body text-sm text-muted-foreground">You can no longer open this call.</Text>
                    ) : null}
                  </Pressable>
                  {removable ? (
                    <Pressable
                      disabled={busy === i.sessionId}
                      onPress={() => void remove(i.sessionId)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${title} from Listen later`}
                      className="mt-2 min-h-7 self-start justify-center rounded-md border border-border-control px-4"
                    >
                      <Text className="font-body text-sm text-foreground">{busy === i.sessionId ? 'Removing…' : 'Remove'}</Text>
                    </Pressable>
                  ) : null}
                  {rowError?.sessionId === i.sessionId ? (
                    <Text accessibilityRole="alert" className="mt-1 font-body text-sm text-destructive">
                      {rowError.text}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
