/**
 * Your forecast (Gong F30.7: submit a forecast from the phone).
 *
 * The rep's own Commit and Best case for this quarter, their target, when forecasts are due, and a box to put in a new
 * number. It reads and writes the website's route (/api/coach/remote/forecast), so a number put in here is the one the
 * manager sees on Pipeline → Forecast, and the open deals behind it are snapshotted by the server at that moment —
 * exactly as on the website. Nothing is kept on the phone.
 *
 * A submission is a new row, never an edit (the board keeps every one, so accuracy can be measured later). The screen
 * says so: "your latest" is what counts.
 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';

import { coachGet, coachPost } from '@/lib/coach-api';
import { humanError } from '@/lib/error-message';
import { answerLost, answerTimedOut } from '@/lib/paid-run-hold';
import { shortDate } from '@/lib/format';
import { localDate } from '@/lib/doors/knock-store';
import {
  CATEGORY_LABEL,
  FORECAST_NOT_SHOWN,
  FORECAST_UNCHECKED,
  amountText,
  dueText,
  forecastLanded,
  latestOwn,
  ownTarget,
  parseForecastAmount,
  periodLabel,
  periodOf,
  type ForecastCategory,
  type ForecastData,
} from '@/lib/forecast';
import { C } from '@/lib/theme';

type Phase = 'loading' | 'ready' | 'error';

export default function ForecastScreen() {
  const period = periodOf(localDate());
  const [data, setData] = useState<ForecastData | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState<ForecastCategory>('commit');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await coachGet<ForecastData>(`/api/coach/remote/forecast?period=${encodeURIComponent(period)}`);
      setData(d);
      setPhase('ready');
      setLoadError(null);
    } catch (e) {
      setLoadError(humanError(e, 'Couldn’t load your forecast. Try again when you have signal.'));
      setPhase('error');
    }
  }, [period]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const amount = parseForecastAmount(text);
  const canSubmit = amount !== null && !saving;

  const submit = useCallback(async () => {
    if (amount === null || saving) return;
    setSaving(true);
    setNotice(null);
    // The newest of this category shown before the press: a lost answer is judged against it.
    const before = data ? (latestOwn(data, category)?.createdAt ?? null) : null;
    try {
      const r = await coachPost<{ ok: boolean; deals: number }>('/api/coach/remote/forecast', {
        kind: 'submit',
        period,
        category,
        amount,
      });
      setText('');
      setNotice({
        ok: true,
        text: `${CATEGORY_LABEL[category]} saved: ${amountText(amount)}, with ${r.deals} open deal${r.deals === 1 ? '' : 's'} closing this quarter behind it.`,
      });
      await load();
    } catch (e) {
      // No answer, or a gateway's with no sentence (sweep 2026-12-26): the forecast may have been saved. It is read back
      // before anything is said, and the typed number is kept until the history shows it.
      if (answerLost(e) || answerTimedOut(e)) {
        try {
          const d = await coachGet<ForecastData>(`/api/coach/remote/forecast?period=${encodeURIComponent(period)}`);
          setData(d);
          if (forecastLanded(before, d, category, amount)) {
            setText('');
            setNotice({ ok: true, text: `${CATEGORY_LABEL[category]} saved: ${amountText(amount)}.` });
          } else setNotice({ ok: false, text: FORECAST_NOT_SHOWN });
        } catch {
          // The read back failed: the history was not seen, so it is not said to be missing from it.
          setNotice({ ok: false, text: FORECAST_UNCHECKED });
        }
        return;
      }
      setNotice({ ok: false, text: humanError(e, 'Couldn’t save your forecast. Nothing was sent; try again.') });
    } finally {
      setSaving(false);
    }
  }, [amount, saving, period, category, load, data]);

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <ScrollView
        contentContainerClassName="px-4 pb-10 pt-4"
        className="flex-1"
        keyboardShouldPersistTaps="handled"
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
        <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">{periodLabel(period)}</Text>
        <Text accessibilityRole="header" className="mt-1 font-heading text-xl text-foreground">
          Your forecast
        </Text>

        {phase === 'loading' ? (
          <View className="items-start gap-3 py-6">
            <ActivityIndicator color={C['muted-foreground']} />
            <Text className="font-body text-base text-muted-foreground">Reading your forecast…</Text>
          </View>
        ) : phase === 'error' || !data ? (
          <View accessibilityRole="alert" className="mt-4 gap-3">
            <Text className="font-body text-base text-foreground">{loadError}</Text>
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
            <Text className="mt-2 font-body text-sm text-muted-foreground">{dueText(data.dueWeekday)}</Text>

            <View className="mt-4 flex-row gap-3">
              {(['commit', 'best_case'] as const).map((c) => {
                const latest = latestOwn(data, c);
                return (
                  <View
                    key={c}
                    accessible
                    accessibilityLabel={
                      latest
                        ? `Your ${CATEGORY_LABEL[c]}: ${amountText(latest.amount)}, put in ${shortDate(latest.createdAt)}.`
                        : `No ${CATEGORY_LABEL[c]} put in yet this quarter.`
                    }
                    className="flex-1 rounded-md border border-border bg-surface p-3"
                  >
                    <Text className="font-emphasis text-xs uppercase tracking-widest text-muted-foreground">
                      {CATEGORY_LABEL[c]}
                    </Text>
                    <Text className="mt-1 font-heading text-lg text-foreground">
                      {amountText(latest ? latest.amount : null)}
                    </Text>
                    <Text className="mt-1 font-body text-xs text-muted-foreground">
                      {latest ? `Your latest, ${shortDate(latest.createdAt)}` : 'Not put in yet'}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text className="mt-3 font-body text-sm text-muted-foreground">
              Your target: {amountText(ownTarget(data))}
              {ownTarget(data) === null ? ' (none set for you this quarter)' : ''}
            </Text>

            <Text className="mt-6 font-heading text-base text-foreground">Put in a number</Text>
            <View className="mt-3 flex-row gap-2" accessibilityRole="radiogroup">
              {(['commit', 'best_case'] as const).map((c) => {
                const on = category === c;
                return (
                  <Pressable
                    key={c}
                    onPress={() => setCategory(c)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    className={`min-h-7 justify-center rounded-md border px-4 ${on ? 'border-primary bg-primary' : 'border-border-control'}`}
                  >
                    <Text className={`font-strong text-base ${on ? 'text-primary-foreground' : 'text-foreground'}`}>
                      {CATEGORY_LABEL[c]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text className="mt-4 font-emphasis text-sm text-muted-foreground">Amount</Text>
            <TextInput
              value={text}
              onChangeText={(t) => {
                setText(t);
                setNotice(null);
              }}
              placeholder="$0"
              keyboardType="decimal-pad"
              accessibilityLabel={`${CATEGORY_LABEL[category]} amount`}
              placeholderTextColor={C['muted-foreground']}
              className="mt-2 min-h-7 rounded-md border border-border-control px-3 font-body text-base text-foreground"
            />
            {text.trim() !== '' && amount === null ? (
              <Text className="mt-1 font-body text-xs text-muted-foreground">
                Type a plain amount, like 12500 or $12,500.
              </Text>
            ) : null}

            <Pressable
              onPress={() => void submit()}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit, busy: saving }}
              className={`mt-4 min-h-7 justify-center self-start rounded-md px-5 ${canSubmit ? 'bg-primary active:bg-primary-pressed' : 'bg-primary opacity-50'}`}
            >
              <Text className="font-strong text-base text-primary-foreground">
                {saving ? 'Saving…' : `Submit ${CATEGORY_LABEL[category]}`}
              </Text>
            </Pressable>

            {notice ? (
              <Text
                accessibilityRole="alert"
                className={`mt-3 font-body text-sm ${notice.ok ? 'text-foreground' : 'text-destructive'}`}
              >
                {notice.text}
              </Text>
            ) : null}

            <Text className="mt-6 font-body text-xs leading-relaxed text-muted-foreground">
              Each number you put in is kept, and your latest is the one that counts. The open deals you expect to close
              this quarter are saved with it, so your manager sees what it rests on — on Pipeline → Forecast.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
