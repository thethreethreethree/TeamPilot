/**
 * The manager's comments on this call (lib/call-comments.ts). Reads the call's Pitch Score ids under RLS, then each
 * score's comments from the website's route, which has already decided what this person may read.
 *
 * Nothing shows for a call with no Pitch Score (nothing can have been commented). A failed read says so — never
 * "no comments", because a coach's note that silently didn't load reads exactly like a manager who said nothing.
 */
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { coachGet } from '@/lib/coach-api';
import { atLabel, commentsPath, mergeComments, parseComments, type CallComment } from '@/lib/call-comments';
import { supabase } from '@/lib/supabase';
import { useOnline } from '@/lib/use-online';
import { reachError } from '@/lib/reach-failure';

/** A call is scored once, occasionally re-scored; more than this would be a data problem, not a reason to read more. */
const MAX_SCORES = 3;

export function CallComments({ sessionId }: { sessionId: string }) {
  const [comments, setComments] = useState<CallComment[] | null>(null);
  const [scored, setScored] = useState(false);
  // The failure's own sentence (reach-failure.ts): no connection, the server's end, or unreachable — never a cause
  // the app didn't check. Null = no failure.
  const [failed, setFailed] = useState<string | null>(null);
  const online = useOnline();

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('pitch_scores')
        .select('id')
        .eq('session_id', sessionId)
        .order('recorded_at', { ascending: false })
        .limit(MAX_SCORES);
      if (error) throw error;
      const ids = ((data ?? []) as { id: string }[]).map((r) => String(r.id));
      setScored(ids.length > 0);
      if (!ids.length) {
        setComments([]);
        setFailed(null);
        return;
      }
      const lists = await Promise.all(
        ids.map(async (id) => {
          const parsed = parseComments(await coachGet<unknown>(commentsPath(id)));
          if (parsed === null) throw new Error('incomplete');
          return parsed;
        }),
      );
      setComments(mergeComments(lists));
      setFailed(null);
    } catch (e) {
      setFailed(reachError(e, online, 'the comments on this call'));
    }
  }, [sessionId, online]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (failed) {
    return (
      <View accessibilityRole="alert" className="mt-4 gap-2">
        <Text className="font-body text-sm text-destructive">{failed}</Text>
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
  if (!scored || !comments?.length) return null;
  return (
    <View className="mt-4 gap-2 rounded-md border border-border bg-surface p-3">
      <Text accessibilityRole="header" className="font-emphasis text-xs uppercase tracking-wide text-muted-foreground">
        Comments
      </Text>
      {comments.map((c) => {
        const at = atLabel(c.timestampS);
        return (
          <View key={c.id} accessible accessibilityLabel={`${at ? `At ${at}: ` : ''}${c.body}${c.edited ? ' (edited)' : ''}`}>
            {at ? <Text className="font-body text-xs tabular-nums text-primary">{at}</Text> : null}
            <Text className="font-body text-base leading-relaxed text-foreground">{c.body}</Text>
            {c.edited ? <Text className="font-body text-xs text-muted-foreground">Edited</Text> : null}
          </View>
        );
      })}
    </View>
  );
}
