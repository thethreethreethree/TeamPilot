/**
 * Holds the app on a "set your own password" screen while the account still carries the team's shared password
 * (must_change_password). See src/lib/password-gate.ts for why, and why it fails open.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/lib/theme';
import { coachPost } from '@/lib/coach-api';
import { mustChangePassword } from '@/lib/password-gate';
import { newPasswordProblem } from '@/lib/password-policy';

export function PasswordGate({ userId, children }: { userId: string | null; children: React.ReactNode }) {
  // null = not yet known; the app shows as normal until the read says otherwise (fails open).
  const [required, setRequired] = useState<{ userId: string; value: boolean } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    mustChangePassword(userId).then((value) => {
      if (live) setRequired({ userId, value });
    });
    return () => {
      live = false;
    };
  }, [userId]);

  if (userId && required?.userId === userId && required.value) {
    return <SetOwnPassword onDone={() => setRequired({ userId, value: false })} />;
  }
  return <>{children}</>;
}

function SetOwnPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const problem = newPasswordProblem(pw, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await coachPost<{ ok: boolean }>('/api/team/set-password', { password: pw });
      onDone();
    } catch (e) {
      // The server's own sentence (its password policy, or what failed); never a guess at a cause.
      setError(e instanceof Error && e.message ? e.message : 'Your password could not be set. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background px-5" edges={['top', 'bottom']}>
      <View className="flex-1 justify-center">
        <Text accessibilityRole="header" className="font-heading text-xl text-foreground">
          Set your own password
        </Text>
        <Text className="mt-2 font-body text-base leading-relaxed text-muted-foreground">
          Your account was set up with your team&rsquo;s shared password. Choose one only you know before you
          continue. Use at least 8 characters with an uppercase and a lowercase letter, a number and a special
          character.
        </Text>

        <Text className="mt-5 font-emphasis text-sm text-muted-foreground">New password</Text>
        <TextInput
          accessibilityLabel="New password"
          value={pw}
          onChangeText={setPw}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          placeholderTextColor={C['muted-foreground']}
          className="mt-2 min-h-7 rounded-md border border-border-control px-3 font-body text-base text-foreground"
        />
        <Text className="mt-4 font-emphasis text-sm text-muted-foreground">Type it again</Text>
        <TextInput
          accessibilityLabel="Type the new password again"
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          onSubmitEditing={submit}
          placeholderTextColor={C['muted-foreground']}
          className="mt-2 min-h-7 rounded-md border border-border-control px-3 font-body text-base text-foreground"
        />

        {error ? (
          <Text accessibilityRole="alert" className="mt-3 font-body text-sm leading-relaxed text-destructive">
            {error}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={submit}
          className="mt-5 min-h-7 flex-row items-center justify-center gap-2 rounded-md bg-primary px-5 active:bg-primary-pressed"
        >
          {busy ? <ActivityIndicator color={C['primary-foreground']} /> : null}
          <Text className="font-strong text-base text-primary-foreground">
            {busy ? 'Saving…' : 'Save and continue'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
