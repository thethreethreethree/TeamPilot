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
import { useFocusEffect, useRouter } from 'expo-router';

import { coachGet, coachPost } from '@/lib/coach-api';
import { humanError } from '@/lib/error-message';
import { addBody, isLibraryReply, LIBRARY_MINE_PATH, LIBRARY_PATH, savedSessions } from '@/lib/listen-later';
import { shortDate } from '@/lib/format';
import {
  accountTitle,
  callTitle,
  isAccountsReply,
  changeLine,
  isCallsReply,
  objectionLine,
  newestFirst,
  PULSE_ACCOUNTS_PATH,
  PULSE_CALLS_PATH,
  pulseHeadline,
  pulsePath,
  pulseWindow,
  type PulseAccount,
  type PulseCall,
  type PulseData,
} from '@/lib/pulse';
import { C } from '@/lib/theme';

type Phase = 'loading' | 'ready' | 'error';

export default function PulseScreen() {
  const router = useRouter();
  const [data, setData] = useState<PulseData | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The calls section loads on its own: a failed calls read must not hide the deal changes, nor the reverse.
  const [calls, setCalls] = useState<PulseCall[] | null>(null);
  const [callsError, setCallsError] = useState<string | null>(null);
  // Account recaps load on their own too, for the same reason.
  const [accounts, setAccounts] = useState<PulseAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  // Listen later: which calls are already saved (null = unknown, so no button: the library would keep a second copy).
  const [saved, setSaved] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{
    sessionId: string;
    text: string;
  } | null>(null);

  const loadSaved = useCallback(async () => {
    try {
      const d = await coachGet<unknown>(LIBRARY_MINE_PATH);
      setSaved(isLibraryReply(d) && d.available ? savedSessions(d.items) : null);
    } catch {
      setSaved(null);
    }
  }, []);

  const listenLater = async (sessionId: string) => {
    setSaving(sessionId);
    setSaveError(null);
    try {
      await coachPost(LIBRARY_PATH, addBody(sessionId));
      setSaved((cur) => new Set([...(cur ?? []), sessionId]));
    } catch (e) {
      setSaveError({
        sessionId,
        text: humanError(e, 'Couldn’t save it. Try again.'),
      });
    } finally {
      setSaving(null);
    }
  };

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

  const loadAccounts = useCallback(async () => {
    try {
      const d = await coachGet<unknown>(PULSE_ACCOUNTS_PATH);
      if (!isAccountsReply(d)) throw new Error('incomplete');
      setAccounts(d.accounts);
      setAccountsError(null);
    } catch (e) {
      setAccounts(null);
      setAccountsError(humanError(e, 'Couldn’t load account recaps. Pull down to try again.'));
    }
  }, []);

  const load = useCallback(async () => {
    void loadCalls();
    void loadAccounts();
    void loadSaved();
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
  }, [loadCalls, loadAccounts, loadSaved]);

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
                    <View key={c.sessionId} className="rounded-md border border-border bg-surface p-3">
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/(app)/[id]',
                            params: { id: c.sessionId },
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`${t.title}, ${t.byline}. ${c.keyPoints.join('. ')}${c.nextSteps.length ? `. Next: ${c.nextSteps.join('. ')}` : ''}${ob ? `. Objections: ${ob.text}` : ''}. Open the call.`}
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
                          <Text
                            className={`mt-2 font-body text-sm ${ob.unhandled ? 'text-destructive' : 'text-muted-foreground'}`}
                          >
                            {ob.unhandled ? 'Objections not handled: ' : 'Objections: '}
                            {ob.text}
                          </Text>
                        ) : null}
                      </Pressable>
                      {saved === null ? null : saved.has(c.sessionId) ? (
                        <Text className="mt-2 font-body text-xs text-muted-foreground">In Listen later</Text>
                      ) : (
                        <Pressable
                          disabled={saving === c.sessionId}
                          onPress={() => void listenLater(c.sessionId)}
                          accessibilityRole="button"
                          accessibilityLabel={`Save ${t.title} to Listen later`}
                          className="mt-2 min-h-7 self-start justify-center rounded-md border border-border-control px-4"
                        >
                          <Text className="font-body text-sm text-foreground">
                            {saving === c.sessionId ? 'Saving…' : 'Listen later'}
                          </Text>
                        </Pressable>
                      )}
                      {saveError?.sessionId === c.sessionId ? (
                        <Text accessibilityRole="alert" className="mt-1 font-body text-sm text-destructive">
                          {saveError.text}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}

            <Text accessibilityRole="header" className="mt-8 font-heading text-lg text-foreground">
              Accounts this week
            </Text>
            <Text className="mt-1 font-body text-xs text-muted-foreground">
              Where each account stands, from a recap of its latest calls written this week.
            </Text>
            {accountsError ? (
              <Text accessibilityRole="alert" className="mt-3 font-body text-base text-destructive">
                {accountsError}
              </Text>
            ) : accounts === null ? (
              <View className="mt-3 flex-row items-center gap-2">
                <ActivityIndicator color={C['muted-foreground']} />
                <Text className="font-body text-sm text-muted-foreground">Reading accounts…</Text>
              </View>
            ) : accounts.length === 0 ? (
              <Text className="mt-3 font-body text-base text-muted-foreground">
                No account recaps written in the last 7 days. A recap is written from an account’s page on the website.
              </Text>
            ) : (
              <View className="mt-3 gap-3">
                {accounts.map((a) => {
                  const t = accountTitle(a);
                  return (
                    <View
                      key={a.accountId}
                      accessible
                      accessibilityLabel={`${t.title}, ${t.byline}. ${a.standing ?? ''}${a.risks.length ? ` Risks: ${a.risks.join('. ')}.` : ''}${a.nextSteps.length ? ` Next: ${a.nextSteps.join('. ')}.` : ''}`}
                      className="rounded-md border border-border bg-surface p-3"
                    >
                      <Text className="font-strong text-base text-foreground" numberOfLines={1}>
                        {t.title}
                      </Text>
                      <Text className="mt-0.5 font-body text-xs text-muted-foreground">{t.byline}</Text>
                      {a.standing ? <Text className="mt-1.5 font-body text-sm text-foreground">{a.standing}</Text> : null}
                      {a.risks.length ? (
                        <>
                          <Text className="mt-2 font-emphasis text-xs uppercase tracking-widest text-destructive">Risks</Text>
                          {a.risks.map((r, i) => (
                            <Text key={`r${i}`} className="mt-1 font-body text-sm text-foreground">
                              • {r}
                            </Text>
                          ))}
                        </>
                      ) : null}
                      {a.nextSteps.length ? (
                        <>
                          <Text className="mt-2 font-emphasis text-xs uppercase tracking-widest text-primary">Next steps</Text>
                          {a.nextSteps.map((n, i) => (
                            <Text key={`n${i}`} className="mt-1 font-body text-sm text-foreground">
                              → {n}
                            </Text>
                          ))}
                        </>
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
