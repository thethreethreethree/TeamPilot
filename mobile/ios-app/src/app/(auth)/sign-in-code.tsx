/**
 * The sign-in code step (multi-factor sign-in on the phone, 2026-12-07). Reached only when the database says this
 * session must pass a code (rss_mfa_ok — see lib/sign-in-code.ts): the person turned codes on, on the website.
 *
 * One field, one button. The code is checked against the account's authenticator on THIS phone's session; once it
 * passes, the auth gate re-asks the database and opens the app. Sign out is always offered, so nobody is stuck here.
 */
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth-context';
import { codeDigits } from '@/lib/sign-in-code';
import { C } from '@/lib/theme';

export default function SignInCodeScreen() {
  const { verifyCode, signOut } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const message = await verifyCode(code);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  const canSubmit = codeDigits(code) !== null && !busy;

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="grow justify-center px-5 py-6" keyboardShouldPersistTaps="handled">
          <Text className="font-emphasis text-xs uppercase tracking-widest text-primary">Sign-in code</Text>
          <Text accessibilityRole="header" className="mt-1 font-heading text-xl text-foreground">
            Enter the code from your authenticator app
          </Text>
          <Text className="mt-2 font-body text-base leading-relaxed text-muted-foreground">
            You turned on sign-in codes for your account, so the app needs the 6-digit code your authenticator app shows right
            now.
          </Text>

          <TextInput
            value={code}
            onChangeText={(t) => {
              setCode(t);
              setError(null);
            }}
            onSubmitEditing={() => void onSubmit()}
            placeholder="123 456"
            placeholderTextColor={C['muted-foreground']}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={9}
            autoFocus
            accessibilityLabel="Sign-in code"
            className="mt-5 min-h-7 rounded-md border border-border-control px-3 font-body text-xl tracking-widest text-foreground"
          />

          {error ? (
            <Text accessibilityRole="alert" className="mt-3 font-body text-base text-destructive">
              {error}
            </Text>
          ) : null}

          <Pressable
            onPress={() => void onSubmit()}
            disabled={!canSubmit}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit, busy }}
            accessibilityLabel={busy ? 'Checking the code' : 'Continue'}
            // The sign-in button's own classes (min-h-7 = 48dp, above the 44pt iOS floor).
            className="mt-6 min-h-7 flex-row items-center justify-center gap-2 rounded-md bg-primary px-5 active:bg-primary-pressed disabled:opacity-50"
          >
            {busy ? (
              <ActivityIndicator color={C['primary-foreground']} />
            ) : (
              <Text className="font-strong text-base text-primary-foreground">Continue</Text>
            )}
          </Pressable>

          <View className="mt-6">
            <Pressable onPress={() => void signOut()} accessibilityRole="button" className="min-h-7 self-start justify-center">
              <Text className="font-body text-base text-muted-foreground underline">Sign out</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
