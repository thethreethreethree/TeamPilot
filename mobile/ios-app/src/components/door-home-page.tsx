/**
 * The door tracker's home screen — page 0 of the two-page pager.
 *
 * Reads down the screen exactly as the founder's mockup does: the date, the
 * greeting, WHY today's number is what it is, the three counts, and then the
 * money. The target card sits ABOVE the dials on purpose — a rep should read why
 * eighty doors before they read how few of them they have knocked.
 *
 * TAPPING A DIAL OPENS THE QUICK-LOG, it does not add one. A knock is a logged
 * event that requires an outcome, and a "presentation" is a recorded pitch — so
 * there is nothing a bare +1 could honestly write. The dials are a live summary
 * of what has actually been logged, and they refresh when the rep comes back.
 *
 * NO LONG-PRESS DECREMENT. Dropped by the 10 September update for the same
 * reason: real counts are immutable logged events, so there is nothing to take
 * back from here. Undo lives in the door log.
 *
 * WHAT IT REFUSES TO DO. With no goal set it does NOT render three empty rings
 * against a target of zero — that reads as "you have achieved none of your goal"
 * to the one rep who has no goal to achieve. It says so, and names the manager
 * who can fix it. Likewise the cash box shows sales, never `$0`, when no value
 * per sale has been set.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { DoorDial } from '@/components/door-dial';
import { StartKnockingButton } from '@/components/start-knocking-button';
import { useAuth } from '@/lib/auth-context';
import { readMyProfile } from '@/lib/profile';
import { countByOutcome, listKnocks, localDate } from '@/lib/doors/knock-store';
import { C } from '@/lib/theme';
import { cashBox, dialFill, money, salesToGoalText, targetSentence } from '@/lib/doors/day-target';
import { fetchDayTarget, setTodayGoal } from '@/lib/doors/day-target-api';
import { readGoalInput, SET_GOAL_HINT } from '@/lib/doors/goal-input';
import type { DayTargetView } from '@/lib/doors/day-target-view';
import { deviceTimeZone } from '@/lib/doors/day-target-view';
import {
  NO_GOAL_BODY,
  NO_GOAL_TITLE,
  TAP_HINT,
  TARGET_HEADING,
  UNAVAILABLE_BODY,
  UNAVAILABLE_TITLE,
  FIX_TODAY_HINT,
  FIX_TODAY_LABEL,
  dateEyebrow,
  doorScreenState,
  goalBasisLine,
  greeting,
  pendingNote,
} from '@/lib/doors/door-screen-view';
import { reachError } from '@/lib/reach-failure';
import { useOnline } from '@/lib/use-online';

export function DoorHomePage() {
  const router = useRouter();
  const { user } = useAuth();
  // Read the same way the existing home does, so both pages of the pager greet
  // the rep with the same name from the same source.
  const [fullName, setFullName] = useState<string | null>(null);
  const online = useOnline();

  const [view, setView] = useState<DayTargetView | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<'unavailable' | 'error' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  /** Doors this phone has logged today that the server has not seen yet. */
  const [pending, setPending] = useState(0);

  const load = useCallback(async () => {
    // Read the outbox FIRST and separately, because it is the half that never
    // needs a network: whatever the server says next, this count is exact.
    const id = user?.id;
    if (id) {
      const knocks = await listKnocks(id).catch(() => []);
      const counts = countByOutcome(knocks, localDate());
      setPending(Object.values(counts).reduce((a, b) => a + b, 0));
    }
    const result = await fetchDayTarget(deviceTimeZone());
    setLoading(false);
    if (result.ok) {
      setView(result.view);
      setFailure(null);
      setMessage(null);
      return;
    }
    // The previous day's figures are NOT left on screen under a failure — that
    // would attribute yesterday's counts to today.
    setView(null);
    if (result.reason === 'unavailable') {
      setFailure('unavailable');
      return;
    }
    setFailure('error');
    setMessage(
      result.reason === 'failed' && result.message
        ? result.message
        : reachError(null, online, 'your door target'),
    );
  }, [online, user?.id]);

  // Refetch on every focus: the rep comes back here straight after logging a
  // knock, and a stale count is the one thing this screen cannot show.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // The name changes about never, so it is read once rather than on every focus.
  useEffect(() => {
    const id = user?.id;
    if (!id || fullName !== null) return;
    let alive = true;
    void (async () => {
      try {
        const p = await readMyProfile(id);
        if (alive) setFullName(p.fullName);
      } catch {
        // A greeting without a name is "Afternoon", which is fine.
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.id, fullName]);

  const state = doorScreenState({ loading, failure, salesGoal: view?.salesGoal ?? null });
  const hello = greeting(fullName, user?.email ?? null);
  const eyebrow = view ? dateEyebrow(view.localDate) : '';

  return (
    <ScrollView
      contentContainerClassName="px-5 pb-10"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={C['muted-foreground']}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View className="mt-4">
        {eyebrow ? (
          // AMBER AND UPPERCASE, which is the mockup's treatment and not a
          // decoration: it is the only accent above the fold, and it is what
          // makes the date read as a heading rather than as small print.
          <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">
            {eyebrow}
          </Text>
        ) : null}
        <Text accessibilityRole="header" className="mt-1 font-heading text-3xl text-foreground">
          {hello}
        </Text>
      </View>

      {state === 'loading' ? (
        <View
          accessible
          accessibilityState={{ busy: true }}
          accessibilityLabel="Working out today's target"
          className="mt-10 flex-row items-center gap-2"
        >
          <ActivityIndicator color={C['muted-foreground']} />
          <Text className="font-body text-base text-muted-foreground">
            Working out today&apos;s target…
          </Text>
        </View>
      ) : null}

      {state === 'unavailable' ? (
        <Panel title={UNAVAILABLE_TITLE} body={UNAVAILABLE_BODY} />
      ) : null}

      {state === 'error' ? (
        <Panel title="Could not load today's target" body={message ?? ''} />
      ) : null}

      {state === 'no-goal' ? <Panel title={NO_GOAL_TITLE} body={NO_GOAL_BODY} /> : null}

      {state === 'ready' && view ? (
        <ReadyState
          view={view}
          onLog={() => router.push('/(app)/doors')}
          pending={pending}
          onGoalSaved={load}
        />
      ) : null}

      {/* REV 1 (founder, confirmed 2026-09-29): "Start Knocking" at the bottom of the page a rep LANDS
          on. In EVERY state, not only 'ready' — a target that is loading, missing or failed to load is no
          reason to make a rep swipe before they can start a shift. */}
      <StartKnockingButton onPress={() => router.push('/(app)/doors')} />
    </ScrollView>
  );
}

/** One bordered explanation. Used for every state that is not the numbers. */
function Panel({ title, body }: { title: string; body: string }) {
  return (
    <View className="mt-6 rounded-xl border border-border-control px-4 py-4">
      <Text className="font-strong text-base text-foreground">{title}</Text>
      {body ? (
        <Text className="mt-1 font-body text-sm leading-relaxed text-muted-foreground">{body}</Text>
      ) : null}
    </View>
  );
}

function ReadyState({
  view,
  onLog,
  pending,
  onGoalSaved,
}: {
  view: DayTargetView;
  onLog: () => void;
  pending: number;
  /** Reload the day target after the rep saves a goal, so every number on the screen follows it. */
  onGoalSaved: () => Promise<void>;
}) {
  // THE GOAL IS THE REP'S TO SET, FOR TODAY (0455, 2026-12-08). A tester on the app: "Make sure they can edit their
  // goal for the day. Let them click it and set the goal." So the card that shows the goal IS the control: tap it,
  // type a number, save. Tomorrow the manager's (or the derived) goal comes back on its own.
  const [editing, setEditing] = useState(false);
  const [goalText, setGoalText] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const online = useOnline();
  const startEditing = () => {
    setGoalText(String(view.salesGoal ?? view.soldTarget));
    setGoalError(null);
    setEditing(true);
  };
  const saveGoal = async () => {
    const input = readGoalInput(goalText);
    if (!input.ok) {
      setGoalError(input.message);
      return;
    }
    setSaving(true);
    const result = await setTodayGoal(input.goal, deviceTimeZone());
    if (!result.ok) {
      setSaving(false);
      setGoalError(
        result.reason === 'unavailable'
          ? "Setting your own goal isn't switched on for your team yet."
          : (result.message ?? `Your goal did not save. ${reachError(null, online, 'the server')}`),
      );
      return;
    }
    // Reload BEFORE closing the editor, so the card never shows the old goal for a moment after Save.
    await onGoalSaved();
    setSaving(false);
    setEditing(false);
  };
  const box = cashBox(view.today.sold, view.soldTarget, view.saleValueCents);
  // The dials are the SERVER's counts. When the phone is holding knocks it has
  // not managed to send, the dials are a floor and the rep is told so — see
  // pendingNote. The macro home's bubbles used to carry this; they are gone.
  const holding = pendingNote(pending);

  return (
    <>
      {/* WHY before HOW MANY. */}
      <View className="mt-6 rounded-xl border border-border-control px-4 py-4">
        <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">
          {TARGET_HEADING}
        </Text>
        <Text className="mt-2 font-body text-base leading-relaxed text-foreground">
          {targetSentence(
            view.closeRatio,
            view.contactRatio,
            view.soldTarget,
            view.doorsTarget,
            view.usedStarter,
          )}
        </Text>
        {/* WHERE THE NUMBER CAME FROM. The goal is derived automatically now, and
            a target that appears from nowhere reads as a guess. */}
        {goalBasisLine(view.goalBasis, view.salesGoal ?? view.soldTarget) ? (
          <Text className="mt-2 font-body text-xs leading-relaxed text-muted-foreground">
            {goalBasisLine(view.goalBasis, view.salesGoal ?? view.soldTarget)}
          </Text>
        ) : null}
      </View>

      {/*
        THE FUNNEL, IN THE ORDER IT HAPPENS, AND ON ONE LINE.

        This used to wrap. The reasoning written here was that wrapping beat clipping at a large
        text size - but three 132pt dials never fit a phone row at ANY text size, so it wrapped
        always, and the founder's screenshot shows what that looks like: two dials and a third
        stranded underneath, a triangle that reads as a layout accident because it is one.

        Wrapping is gone and the dials are three flex-1 columns instead, so the row divides the
        width rather than overflowing it. The number inside is still safe at a large text size: the
        ring is fixed geometry, and the one thing that could outgrow its column - the label - is now
        held to a single line that shrinks to fit.
      */}
      <View className="mt-6 flex-row items-start justify-center gap-2">
        <DoorDial
          label="Doors"
          count={view.today.doors}
          target={view.doorsTarget}
          fill={dialFill(view.today.doors, view.doorsTarget)}
          onTap={onLog}
        />
        <DoorDial
          label="Presentations"
          count={view.today.presentations}
          target={view.presentationsTarget}
          fill={dialFill(view.today.presentations, view.presentationsTarget)}
          onTap={onLog}
        />
        <DoorDial
          label="Sold"
          count={view.today.sold}
          target={view.soldTarget}
          fill={dialFill(view.today.sold, view.soldTarget)}
          onTap={onLog}
        />
      </View>

      <Text className="mt-3 text-center font-emphasis text-xs uppercase tracking-widest text-muted-foreground">
        {TAP_HINT}
      </Text>

      {holding ? (
        <Text className="mt-2 text-center font-body text-xs leading-relaxed text-muted-foreground">
          {holding}
        </Text>
      ) : null}

      {/* The cash box. Money only when a manager has set a value per sale. Tapping it sets today's goal. */}
      {editing ? (
        <View className="mt-6 rounded-xl border border-primary px-4 py-4">
          <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">
            Your sales goal for today
          </Text>
          <TextInput
            value={goalText}
            onChangeText={(t) => {
              setGoalText(t);
              setGoalError(null);
            }}
            editable={!saving}
            autoFocus
            keyboardType="number-pad"
            maxLength={3}
            returnKeyType="done"
            onSubmitEditing={() => void saveGoal()}
            accessibilityLabel="Sales goal for today"
            placeholderTextColor={C['muted-foreground']}
            className="mt-2 rounded-lg border border-border-control px-3 py-2 font-heading text-3xl tabular-nums text-foreground"
          />
          {goalError ? (
            <Text
              accessibilityLiveRegion="polite"
              className="mt-2 font-body text-sm text-destructive"
            >
              {goalError}
            </Text>
          ) : null}
          <Text className="mt-2 font-body text-xs leading-relaxed text-muted-foreground">
            Just for today. Tomorrow your usual goal comes back.
          </Text>
          <View className="mt-3 flex-row gap-2">
            <Pressable
              onPress={() => setEditing(false)}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              className="min-h-11 flex-1 items-center justify-center rounded-lg border border-border-control active:bg-surface"
            >
              <Text className="font-strong text-base text-foreground">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void saveGoal()}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Save today's goal"
              accessibilityState={{ busy: saving, disabled: saving }}
              className="min-h-11 flex-1 items-center justify-center rounded-lg bg-primary active:bg-primary-pressed"
            >
              {saving ? (
                <ActivityIndicator color={C['primary-foreground']} />
              ) : (
                <Text className="font-strong text-base text-primary-foreground">Save</Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          onPress={startEditing}
          accessibilityRole="button"
          accessibilityHint={SET_GOAL_HINT}
          className="mt-6 rounded-xl border border-border-control px-4 py-4 active:bg-surface"
        >
          {box.kind === 'money' ? (
            <View className="flex-row flex-wrap items-end justify-between gap-3">
              <View>
                {/* The label is small, dim and letter-spaced; the FIGURE is the
                  loudest thing on the screen. That order is the mockup's whole
                  point - the money is the reason to keep knocking. */}
                <Text className="font-emphasis text-xs uppercase tracking-widest text-muted-foreground">
                  Earned today
                </Text>
                <Text className="mt-1 font-heading text-5xl tabular-nums text-primary">
                  {money(box.earnedCents)}
                </Text>
              </View>
              <View className="items-end">
                <Text className="font-body text-xs tabular-nums text-muted-foreground">
                  {money(box.perSaleCents)} per sale
                </Text>
                <Text className="mt-1 font-body text-xs tabular-nums text-muted-foreground">
                  {box.goalMet ? 'goal met' : `${money(box.toGoalCents)} to goal`}
                </Text>
              </View>
            </View>
          ) : (
            <>
              <Text className="font-body text-sm text-muted-foreground">Sales to goal</Text>
              <Text className="mt-1 font-heading text-2xl text-foreground">
                {salesToGoalText(box.remaining, box.goalMet)}
              </Text>
            </>
          )}
          <Text className="mt-2 font-emphasis text-xs uppercase tracking-widest text-primary">
            {SET_GOAL_HINT}
          </Text>
        </Pressable>
      )}

      {/* The mockup's full-width control at the foot of the screen. It does not reset anything
          - see FIX_TODAY_LABEL for why - it opens the Door Log.

          IT USED TO SAY "the one place where a mis-logged door can already be taken back safely",
          which was true until REV 1 removed "Undo last" from that screen on 2026-09-11. There is
          now no route to taking a door back at all, and whether to restore one is on the build
          board. */}
      <Pressable
        onPress={onLog}
        accessibilityRole="button"
        accessibilityLabel={`${FIX_TODAY_LABEL}. ${FIX_TODAY_HINT}`}
        className="mt-3 min-h-7 items-center justify-center rounded-lg border border-border-control active:bg-surface"
      >
        <Text className="font-emphasis text-xs uppercase tracking-widest text-muted-foreground">
          {FIX_TODAY_LABEL}
        </Text>
      </Pressable>
    </>
  );
}
