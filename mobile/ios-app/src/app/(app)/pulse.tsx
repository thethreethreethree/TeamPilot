/**
 * Pulse — what changed in your deals in the last seven days (Gong F30.7 Business pulse; the CRM-change part).
 *
 * A manager sees their whole team's deals, a rep their own: the server decides (repId=team over the caller's tree),
 * as every team screen in this app does, rather than the phone guessing who manages whom. The list and its wording come
 * from lib/pulse.ts; the changes themselves from the website's event replay.
 *
 * A failed read says so and offers a retry. It is never shown as "no changes" — a quiet week and a dead connection
 * must not look the same.
 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';

import { coachGet } from '@/lib/coach-api';
import { humanError } from '@/lib/error-message';
import { shortDate } from '@/lib/format';
import {
  callTitle,
  changeLine,
  isCallsReply,
  objectionLine,
  newestFirst,
  PULSE_CALLS_PATH,
  pulseHeadline,
  pulsePath,
  pulseWindow,
  type PulseCall,
  type PulseData,
} from '@/lib/pulse';
import { C } from '@/lib/theme';

type Phase = 'loading' | 'ready' | 'error';

export default function PulseScreen() {
  const [data, setData] = useState<PulseData | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The calls section loads on its own: a failed calls read must not hide the deal changes, nor the reverse.
  const [calls, setCalls] = useState<PulseCall[] | null>(null);
  const [callsError, setCallsError] = useState<string | null>(null);

  const loadCalls = useCallback(async () => {
    try {
      const d = await coachGet<unknown>(PULSE_CALLS_PATH);
      if (!isCallsReply(d)) throw new Error('incomplete');
      setCalls(d.calls);
      setCallsError(null);
    } catch (e) {
      setCalls(null);
      setCallsError(humanError(e, 'Couldn’t load recent calls. Pull down to try again.'));
    }
  }, []);

  const load = useCallback(async () => {
    void loadCalls();
    try {
      const d = await coachGet<PulseData>(pulsePath(pulseWindow()));
      if (!Array.isArray(d?.changes) || !d.summary) throw new Error('incomplete');
      setData(d);
      setPhase('ready');
      setError(null);
    } catch (e) {
      setError(humanError(e, 'Couldn’t load what changed. Try again when you have signal.'));
      setPhase('error');
    }
  }, [loadCalls]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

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
        <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">Last 7 days</Text>
        <Text accessibilityRole="header" className="mt-1 font-heading text-xl text-foreground">
          What changed in your deals
        </Text>

        {phase === 'loading' ? (
          <View className="items-start gap-3 py-6">
            <ActivityIndicator color={C['muted-foreground']} />
            <Text className="font-body text-base text-muted-foreground">Reading your deals…</Text>
          </View>
        ) : phase === 'error' || !data ? (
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
        ) : (
          <>
            <Text className="mt-2 font-body text-base text-foreground">{pulseHeadline(data.summary)}</Text>
            <Text className="mt-1 font-body text-xs text-muted-foreground">
              Your team’s deals if you manage one; otherwise your own.
            </Text>

            <View className="mt-4 gap-3">
              {newestFirst(data.changes).map((c, i) => {
                const l = changeLine(c);
                return (
                  <View
                    key={`${c.prospectId}-${c.kind}-${c.at}-${i}`}
                    accessible
                    accessibilityLabel={`${l.deal}: ${l.what}${l.detail ? `, ${l.detail}` : ''}, ${shortDate(c.at)}.`}
                    className="rounded-md border border-border bg-surface p-3"
                  >
                    <View className="flex-row items-baseline justify-between gap-2">
                      <Text className="flex-1 font-strong text-base text-foreground" numberOfLines={1}>
                        {l.deal}
                      </Text>
                      <Text className="font-body text-xs text-muted-foreground">{shortDate(c.at)}</Text>
                    </View>
                    <Text className="mt-1 font-emphasis text-sm text-primary">{l.what}</Text>
                    {l.detail ? <Text className="mt-0.5 font-body text-sm text-muted-foreground">{l.detail}</Text> : null}
                  </View>
                );
              })}
            </View>

            <Text accessibilityRole="header" className="mt-8 font-heading text-lg text-foreground">
              Recent calls
            </Text>
            <Text className="mt-1 font-body text-xs text-muted-foreground">
              What was said and agreed on each call this week, from its stored summary.
            </Text>
            {callsError ? (
              <Text accessibilityRole="alert" className="mt-3 font-body text-base text-destructive">
                {callsError}
              </Text>
            ) : calls === null ? (
              <View className="mt-3 flex-row items-center gap-2">
                <ActivityIndicator color={C['muted-foreground']} />
                <Text className="font-body text-sm text-muted-foreground">Reading calls…</Text>
              </View>
            ) : calls.length === 0 ? (
              <Text className="mt-3 font-body text-base text-muted-foreground">No summarized calls in the last 7 days.</Text>
            ) : (
              <View className="mt-3 gap-3">
                {calls.map((c) => {
                  const t = callTitle(c);
                  const ob = objectionLine(c);
                  return (
                    <View
                      key={c.sessionId}
                      accessible
                      accessibilityLabel={`${t.title}, ${t.byline}. ${c.keyPoints.join('. ')}${c.nextSteps.length ? `. Next: ${c.nextSteps.join('. ')}` : ''}${ob ? `. Objections: ${ob.text}` : ''}`}
                      className="rounded-md border border-border bg-surface p-3"
                    >
                      <Text className="font-strong text-base text-foreground" numberOfLines={1}>
                        {t.title}
                      </Text>
                      <Text className="mt-0.5 font-body text-xs text-muted-foreground">{t.byline}</Text>
                      {c.keyPoints.map((k, i) => (
                        <Text key={`k${i}`} className="mt-1.5 font-body text-sm text-foreground">
                          • {k}
                        </Text>
                      ))}
                      {c.nextSteps.length ? (
                        <>
                          <Text className="mt-2 font-emphasis text-xs uppercase tracking-widest text-primary">Next steps</Text>
                          {c.nextSteps.map((n, i) => (
                            <Text key={`n${i}`} className="mt-1 font-body text-sm text-foreground">
                              → {n}
                            </Text>
                          ))}
                        </>
                      ) : null}
                      {ob ? (
                        <Text className={`mt-2 font-body text-sm ${ob.unhandled ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {ob.unhandled ? 'Objections not handled: ' : 'Objections: '}
                          {ob.text}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
