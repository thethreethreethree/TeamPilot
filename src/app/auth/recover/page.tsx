"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Activity, CheckCircle2, AlertTriangle, Lock } from "lucide-react";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import { detectRecoveryFlow } from "@/lib/auth/recoveryFlow";
import { LearningHint } from "@/components/learning/LearningHint";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { fetchLanding } from "@/lib/nav/landing";
import { authErrorText } from "@/lib/auth/authErrorText";

/**
 * /auth/recover — entry point for Supabase password recovery flows.
 *
 * Why this page exists
 * ────────────────────
 * Supabase's "send password recovery" emails a link to `/auth/v1/verify?
 * token=...&type=recovery&redirect_to=<configured_url>`. After Supabase
 * validates the token it redirects the browser to <configured_url> with
 * the access_token + refresh_token in the URL FRAGMENT (not query
 * string). Without a page that knows how to read that fragment, the
 * user lands on the dashboard root with no signal that they need to
 * set a new password. We've hit this multiple times now (the §1.7
 * audit's F2 item) — building the durable surface instead of patching.
 *
 * Flow:
 *   1. Page mounts. Reads URL fragment for #access_token + #type=recovery.
 *   2. Calls supabase.auth.setSession() with the recovered tokens. The
 *      user now has a temporary session scoped to this password reset.
 *   3. Shows a "set new password" form. Submits via
 *      supabase.auth.updateUser({ password }).
 *   4. On success, redirects to /dashboard.
 *
 * Configure your Supabase project to use THIS URL as the recovery
 * redirect:
 *   Authentication → URL Configuration → Site URL = the deployed origin
 *   Redirect URLs → add `<origin>/auth/recover` and
 *                       `http://localhost:4321/auth/recover`
 */

type Phase =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "submitting" }
  | { kind: "done" }
  | { kind: "error"; message: string };

export default function RecoverPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // A mistake in the form (too short, a mismatch, a password the server refuses) stays ON the form (2026-12-15): the
  // error phase hides it, and the one-time link is already spent, so sending a typo there forced a new email.
  const [formError, setFormError] = useState("");
  // Track once-only token consumption so React 18 strict-mode double-mount
  // doesn't try to re-establish the session and double-trip the rate limit.
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;

    if (!supabaseEnabled) {
      setPhase({
        kind: "error",
        message:
          "Live mode required to recover a password. Demo mode has no auth.",
      });
      return;
    }

    // Supabase can deliver a recovery credential in three shapes — implicit #access_token fragment, PKCE ?code,
    // or ?token_hash verifyOtp — plus an explicit error / a mis-typed link. detectRecoveryFlow makes that
    // decision (pure + unit-tested in recoveryFlow.test.ts, so "handles all formats" can't silently regress to
    // hash-only); we run the matching Supabase call per kind here. Reads must be client-side (SSR has no hash).
    const flow = detectRecoveryFlow(window.location.hash, window.location.search);
    if (flow.kind === "error") {
      setPhase({ kind: "error", message: flow.message });
      return;
    }
    if (flow.kind === "missing") {
      setPhase({
        kind: "error",
        message:
          "Recovery link is missing the auth tokens. Request a new recovery email and try again.",
      });
      return;
    }

    const supabase = createClient();
    void (async () => {
      let establishError: { message: string } | null = null;
      if (flow.kind === "implicit") {
        ({ error: establishError } = await supabase.auth.setSession({
          access_token: flow.accessToken,
          refresh_token: flow.refreshToken,
        }));
      } else if (flow.kind === "pkce") {
        // detectSessionInUrl (on by default) may have already exchanged the one-time code on client init; reuse
        // that session rather than double-consuming the one-time code.
        const { data: existing } = await supabase.auth.getSession();
        if (!existing.session) {
          ({ error: establishError } = await supabase.auth.exchangeCodeForSession(flow.code));
        }
      } else if (flow.kind === "otp") {
        ({ error: establishError } = await supabase.auth.verifyOtp({
          type: "recovery",
          token_hash: flow.tokenHash,
        }));
      }
      if (establishError) {
        setPhase({ kind: "error", message: authErrorText(establishError) });
        return;
      }
      // Clean the credential out of the URL so a back/forward nav or a shared URL doesn't expose the session.
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", window.location.pathname);
      }
      setPhase({ kind: "ready" });
    })();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase.kind !== "ready") return;
    if (password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setFormError("Passwords don't match.");
      return;
    }
    setFormError("");
    setPhase({ kind: "submitting" });
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setFormError(authErrorText(error));
      setPhase({ kind: "ready" });
      return;
    }
    setPhase({ kind: "done" });
    // Land them in their module (not the hub) — same rule as login. Resolve before
    // the delay so the push is instant when the success state finishes showing.
    const landing = await fetchLanding();
    setTimeout(() => {
      router.push(landing);
      router.refresh();
    }, 1200);
  };

  return (
    <div className="min-h-screen bg-base flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-ember-400 to-[#FDE047] flex items-center justify-center shadow-glow">
            <Activity className="w-4 h-4 text-white" aria-hidden />
          </div>
          <span className="text-lg font-bold text-primary">ELOSTATE</span>
        </div>

        <div className="glass-card p-8 fade-in">
          <div className="w-12 h-12 rounded-xl bg-ember-400/10 border border-ember-400/20 flex items-center justify-center mb-5">
            <Lock className="w-6 h-6 text-brand" aria-hidden />
          </div>

          {phase.kind === "loading" && (
            <>
              <h1 className="text-xl font-bold text-primary mb-1">
                Verifying recovery link…
              </h1>
              <p className="text-sm text-muted">
                One second while we exchange your recovery token.
              </p>
            </>
          )}

          {phase.kind === "ready" || phase.kind === "submitting" ? (
            <form onSubmit={submit}>
              <h1 className="text-xl font-bold text-primary mb-1">
                Set a new password
              </h1>
              <p className="text-sm text-muted mb-5">
                At least 8 characters. You&apos;ll be signed in automatically
                after saving.
              </p>
              <LearningHint
                as="block"
                category="Account · Password recovery"
                title="New password"
                whatItIs="The replacement secret for your account, set using the temporary session the recovery link just established."
                why="You reached this page from a one-time link emailed to you — proof you control the inbox. Setting a fresh password here closes the gap without an admin ever seeing or handling your credential."
                how="At least 8 characters. Choose something you don't reuse elsewhere; saving signs you in automatically, so you won't have to enter it again right away."
                principle="Recovery restores access on your own proof of identity — no one else touches the secret."
              >
              <label
                htmlFor="recover-new-password"
                className="block text-xs font-medium text-secondary mb-1.5"
              >
                New password
              </label>
              <PasswordInput
                id="recover-new-password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                disabled={phase.kind === "submitting"}
                className="w-full bg-surface border border-default rounded-lg px-4 py-2.5 text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors text-base mb-4"
                placeholder="••••••••"
              />
              </LearningHint>
              <LearningHint
                as="block"
                category="Account · Password recovery"
                title="Confirm new password"
                whatItIs="A second entry of the same password to catch a typo before it becomes the one you're locked into."
                why="A password you can't see is easy to mistype. Because you won't get another chance to verify it before it takes effect, matching the two entries is the guard against saving a secret you didn't intend."
                how="Re-type the exact password from the field above. If they don't match, saving is blocked and you'll be told before anything changes."
                principle="Confirm the irreversible before committing to it."
              >
              <label
                htmlFor="recover-confirm-password"
                className="block text-xs font-medium text-secondary mb-1.5"
              >
                Confirm new password
              </label>
              <PasswordInput
                id="recover-confirm-password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={phase.kind === "submitting"}
                className="w-full bg-surface border border-default rounded-lg px-4 py-2.5 text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 transition-colors text-base mb-5"
                placeholder="••••••••"
              />
              </LearningHint>
              <LearningHint
                as="block"
                category="Account · Password recovery"
                title="Save new password"
                whatItIs="Commits the new password to your account and, on success, signs you in and sends you to your dashboard."
                why="This is the moment the recovery actually takes effect. It stays disabled until both fields are filled so you can't submit a half-entered reset that leaves your account in an unknown state."
                how="Fill both fields with matching passwords, then save. You'll see a confirmation before being routed onward."
                principle="Act only when the inputs are complete and consistent — never on a half-formed state."
              >
              {formError && (
                <p role="alert" className="text-xs text-red-400 mb-3">
                  {formError}
                </p>
              )}
              <button
                type="submit"
                disabled={phase.kind === "submitting" || !password || !confirm}
                className="w-full flex items-center justify-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-50 disabled:cursor-not-allowed text-[#09090B] font-semibold px-6 py-2.5 rounded-lg transition-all text-sm"
              >
                {phase.kind === "submitting" ? "Saving…" : "Save new password"}
              </button>
              </LearningHint>
            </form>
          ) : null}

          {phase.kind === "done" && (
            <>
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden />
                <h1 className="text-xl font-bold text-primary">
                  Password updated
                </h1>
              </div>
              <p className="text-sm text-muted">Redirecting to your dashboard…</p>
            </>
          )}

          {phase.kind === "error" && (
            <>
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle className="w-5 h-5 text-yellow-300" aria-hidden />
                <h1 className="text-xl font-bold text-primary">
                  Couldn&apos;t complete recovery
                </h1>
              </div>
              <p className="text-sm text-secondary leading-relaxed mb-5">
                {phase.message}
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <Link
                  href="/auth/forgot"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:text-primary"
                >
                  Send a new recovery link
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 text-sm text-muted hover:text-primary"
                >
                  ← Back to sign in
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
