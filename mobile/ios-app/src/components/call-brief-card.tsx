/**
 * The call brief: highlights, next steps and the next meeting (lib/call-brief.ts). Reads only; a remote call with no
 * brief says so, and a failed read says so with Try again — never an empty card that looks like a call with nothing in it.
 */
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { coachGet } from '@/lib/coach-api';
import { briefPath, briefState, type BriefLine, type BriefState } from '@/lib/call-brief';

export function CallBriefCard({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<BriefState | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = briefState(await coachGet<unknown>(briefPath(sessionId)));
      if (s === null) throw new Error('incomplete');
      setState(s);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (failed) {
    return (
      <View accessibilityRole="alert" className="mt-4 gap-2">
        <Text className="font-body text-sm text-destructive">Couldn’t load this call’s brief.</Text>
        <Pressable
          onPress={() => void load()}
          accessibilityRole="button"
          className="min-h-7 self-start justify-center rounded-md border border-border-control px-4"
        >
          <Text className="font-body text-sm text-foreground">Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!state || state.kind === 'none') return null;
  if (state.kind === 'missing') {
    return (
      <Text className="mt-4 font-body text-sm text-muted-foreground">
        No call brief yet. It is written after the call is transcribed, or from the call on the website.
      </Text>
    );
  }
  const b = state.brief;
  return (
    <View className="mt-4 gap-3 rounded-md border border-border bg-surface p-3">
      <Section title="Highlights" items={b.keyPoints} mark="•" />
      <Section title="Next steps" items={b.nextSteps} mark="→" />
      <Section title="Next meeting" items={b.agenda} mark="•" />
      <Section title="Bring up" items={b.bringUp} mark="•" />
      {!b.keyPoints.length && !b.nextSteps.length && !b.agenda.length && !b.bringUp.length ? (
        <Text className="font-body text-sm text-muted-foreground">The brief found nothing to note on this call.</Text>
      ) : null}
    </View>
  );
}

function Section({ title, items, mark }: { title: string; items: BriefLine[]; mark: string }) {
  if (!items.length) return null;
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="font-emphasis text-xs uppercase tracking-wide text-muted-foreground">
        {title}
      </Text>
      {items.map((it, i) => (
        <Text key={i} className="font-body text-base leading-relaxed text-foreground">
          {mark} {it.text}
        </Text>
      ))}
    </View>
  );
}
