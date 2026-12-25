"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import { signupConfirmRedirectUrl } from "@/lib/auth/passwordRecovery";
import { Activity, CheckCircle2, Loader2, ArrowRight, KeyRound } from "lucide-react";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { authErrorText } from "@/lib/auth/authErrorText";
import { clearPendingRedeem, rememberPendingRedeem } from "@/lib/team/pendingInvite";
import { browserTimeZone } from "@/lib/datetime/browserTimeZone";
import { fetchLanding } from "@/lib/nav/landing";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/**
 * /redeem — pilot access-code redemption (self-serve pilot onboarding).
 *
 * Flow:
 *   1. "code"    — enter the 7-char access key → validate (non-consuming) → show module.
 *   2. "details" — Company name + Email + Password (+ optional name) → sign up → redeem.
 *   3. "done"    — redirect to the module's landing page.
 *
 * The code is only consumed at step 2 (redeem_pilot_code). Mirrors /invite/[code]
 * but creates a NEW company provisioned for the code's module.
 */

// What the page says when the redeem answer never arrived and the account could not be confirmed as made.
const REDEEM_NO_ANSWER =
  "The server did not answer, so your key may have been used. Press Create account again: if your company was made, this page takes you to it.";

const MODULE_LABEL: Record<string, string> = {
  elostate: "ELOSTATE — Complete System",
  care: "C.A.R.E — Customer Support Engine",
  sales_coach: "Sales Coach",
  // A Remote-Sales-only owner code (0586, 2026-12-23).
  remote_sales: "Remote Sales — phone and video sales calls",
};

function RedeemInner() {
  const router = useRouter();
  const search = useSearchParams();

  // Errors are surfaced INLINE within the code/details phases (setError), so there is no terminal
  // "error" phase — every failure leaves the user on the current step able to retry or go back.
  const [phase, setPhase] = useState<"code" | "details" | "done">("code");
  const [code, setCode] = useState("");
  const [module, setModule] = useState<string>("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState("");
  // An account already exists for the email: the error carries a sign-in link that returns here (supervisor round 2,
  // 2026-12-24 — it used to say "Sign in first (top-right)", and this page has no sign-in at the top right).
  const [signInFirst, setSignInFirst] = useState(false);
  // The time zone the new company was given (2026-12-24, supervisor): said on the done screen so an owner who signed up
  // while travelling knows to change it in Settings.
  const [savedZone, setSavedZone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Synchronous latch for account-create/redeem: the button disables on `busy`
  // a render too late, so a double-click would fire a second signUp (erroring
  // "already registered" on the user's own click) or a second redeem POST.
  const creatingRef = useRef(false);
  // A redeem whose answer never arrived (2026-12-24): the key may have been used, and the next press is refused as
  // "already been used" while the new company exists. Set when an answer was lost, so a later refusal checks first.
  const maybeMadeRef = useRef(false);
  const [notice, setNotice] = useState("");

  // Prefill (only) a code passed in the URL (?code=XXXXXXX) so a /redeem?code=…
  // deep link lands with the key filled in. We deliberately do NOT auto-submit —
  // the visitor reviews the prefilled key and clicks Continue themselves. (If we
  // ever want one-click deep-link redemption, call validateCode() here once the
  // code is set — flagged as an option, not wired, to keep the flow user-driven.)
  useEffect(() => {
    const q = search.get("code");
    if (q) setCode(q.toUpperCase());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!supabaseEnabled) {
      setError("Live mode required to redeem an access code.");
      return;
    }
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      setError("Enter your access key.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/pilot/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: normalized }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't check that code.");
      if (data.redeemed) throw new Error("This access key has already been used.");
      if (!data.valid) throw new Error("That access key isn't valid. Check it and try again.");
      setModule(data.module);
      setCode(normalized);
      setPhase("details");
    } catch (err) {
      setError(authErrorText(err, "Couldn't check that code."));
    } finally {
      setBusy(false);
    }
  };

  // The person's own company, read through their own session (the own-profile read policy). null when there is none,
  // undefined when it could not be read.
  const ownCompany = async (userId: string): Promise<string | null | undefined> => {
    try {
      const { data, error: readErr } = await createClient()
        .from("profiles")
        .select("company_id")
        .eq("id", userId)
        .maybeSingle();
      if (readErr) return undefined;
      return (data?.company_id as string | null | undefined) ?? null;
    } catch {
      return undefined;
    }
  };

  // After a lost answer: if the person now has a company, the key went through, so finish instead of leaving them on
  // a refusal. Only for someone who had no company before this press.
  const finishIfMade = async (userId: string): Promise<boolean> => {
    if (!(await ownCompany(userId))) return false;
    clearPendingRedeem();
    maybeMadeRef.current = false;
    setPhase("done");
    const landing = await fetchLanding();
    setTimeout(() => router.push(landing), 1400);
    return true;
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingRef.current) return;
    creatingRef.current = true;
    setError("");
    setSignInFirst(false);
    setNotice("");
    setBusy(true);
    try {
      const supabase = createClient();

      // If the visitor is ALREADY authenticated — they signed in earlier, or they
      // just confirmed their email (the confirmation link establishes a session) and
      // came back — skip sign-up entirely and redeem with the existing session.
      // Calling signUp again on an existing email would fail "already registered" and
      // dead-end the flow.
      const { data: existing } = await supabase.auth.getUser();
      let userId = existing.user?.id ?? null;
      // Someone who already had a company is refused by the server ("already belongs to a company"); a lost answer
      // for them must never read as done. A company that could not be read counts as had, so nothing is assumed.
      // After a lost answer the earlier press already found no company: re-reading now would see the one it made.
      let hadCompany = false;
      if (existing.user && !maybeMadeRef.current) hadCompany = (await ownCompany(existing.user.id)) !== null;
      if (!existing.user) {
        // 8, as recovery, first-login set-password and team passwords require (audit 2026-12-15: this page took 6).
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: signupConfirmRedirectUrl() },
        });
        if (signUpErr) {
          // A pre-existing account on this email lands here. Guide them to sign in
          // rather than silently failing — the code is still unredeemed.
          const msg = /already|registered|exists/i.test(signUpErr.message)
            ? "An account already exists for that email. Sign in with it, then come back here to finish with your key."
            : signUpErr.message;
          setSignInFirst(/already|registered|exists/i.test(signUpErr.message));
          throw new Error(msg);
        }
        if (!signUpData.session) {
          // Email confirmation is enabled on the project → no session yet. The code
          // is still unredeemed; ask them to confirm and return. Onboarding points back here meanwhile (2026-12-15).
          rememberPendingRedeem();
          setNotice(
            "Check your email to confirm your account, then return to this page and re-enter your key to finish."
          );
          creatingRef.current = false;
          setBusy(false);
          return;
        }
        userId = signUpData.session.user.id;
      }
      const canFinish = !hadCompany && userId !== null;
      let res: Response;
      try {
        res = await fetch("/api/pilot/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // The owner's own time zone, so the new company's "today" is theirs, not UTC (2026-12-24).
          body: JSON.stringify({ code, companyName, fullName: fullName || null, timezone: browserTimeZone() }),
        });
      } catch {
        if (canFinish && (await finishIfMade(userId!))) return;
        maybeMadeRef.current = canFinish;
        throw new Error(REDEEM_NO_ANSWER);
      }
      const data = (await res.json().catch(() => null)) as { error?: string; timezone?: unknown; landing?: string } | null;
      if (!res.ok || !data) {
        // No sentence (a gateway page, or a body cut off) is as unknown as no answer; a refusal after a lost answer may
        // be this person's own earlier press.
        const unknown = !data || answerMayHaveLanded(res.status, data);
        if (canFinish && (unknown || maybeMadeRef.current) && (await finishIfMade(userId!))) return;
        if (unknown) {
          maybeMadeRef.current = canFinish;
          throw new Error(REDEEM_NO_ANSWER);
        }
        throw new Error(data!.error ?? "Redemption failed.");
      }
      clearPendingRedeem();
      const zone = typeof data.timezone === "string" && data.timezone ? data.timezone : null;
      setSavedZone(zone);
      setPhase("done");
      // A beat longer when there is a time zone line to read.
      setTimeout(() => router.push(data.landing ?? "/dashboard"), zone ? 2600 : 1400);
    } catch (err) {
      setError(authErrorText(err));
      creatingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-base flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-ember-400 to-[#FDE047] flex items-center justify-center shadow-glow">
            <Activity className="w-5 h-5 text-primary" />
          </div>
          <span className="text-xl font-bold text-primary">ELOSTATE</span>
        </div>

        <div className="glass-card p-8">
          {phase === "code" && (
            <>
              <div className="flex items-center gap-2 mb-1">
                <KeyRound className="w-4 h-4 text-brand" aria-hidden />
                <h1 className="text-lg font-semibold text-primary">Enter your access key</h1>
              </div>
              <p className="text-sm text-secondary mb-6">
                Your pilot access key unlocks account creation. Don&apos;t have one?{" "}
                <a href="/login?mode=signup" className="text-brand hover:text-primary">
                  Request access
                </a>
                .
              </p>
              <form onSubmit={validateCode} className="space-y-3">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="e.g. ABCD234"
                  maxLength={7}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Access key"
                  className="w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-base tracking-[0.3em] font-mono text-center uppercase text-primary focus:outline-none focus:border-ember-400/50"
                />
                {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold py-2.5 rounded-lg transition-all text-sm"
                >
                  {busy ? "Checking…" : "Continue"}
                  {!busy && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </>
          )}

          {phase === "details" && (
            <>
              <h1 className="text-lg font-semibold text-primary mb-1">Create your account</h1>
              <p className="text-sm text-secondary mb-1">
                Your key unlocks{" "}
                <span className="font-semibold text-brand">
                  {MODULE_LABEL[module] ?? "ELOSTATE"}
                </span>
                .
              </p>
              <p className="text-xs text-muted mb-5">Set up your company and sign-in.</p>
              <form onSubmit={createAccount} className="space-y-3">
                <div>
                  <label className="text-xs text-secondary mb-1 block">Company name</label>
                  <input aria-label="Company name"
                    value={companyName}
                    maxLength={200}
                    onChange={(e) => setCompanyName(e.target.value)}
                    required
                    placeholder="Acme Inc."
                    autoFocus
                    className="w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-ember-400/50"
                  />
                </div>
                <div>
                  <label className="text-xs text-secondary mb-1 block">Work email</label>
                  <input aria-label="Work email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-ember-400/50"
                  />
                </div>
                <div>
                  <label className="text-xs text-secondary mb-1 block">Password</label>
                  <PasswordInput aria-label="Password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-ember-400/50"
                  />
                </div>
                <div>
                  <label className="text-xs text-secondary mb-1 block">
                    Your name <span className="text-muted">(optional)</span>
                  </label>
                  <input aria-label="Your name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    maxLength={200}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    className="w-full bg-surface border border-default rounded-lg px-3.5 py-2.5 text-sm text-primary focus:outline-none focus:border-ember-400/50"
                  />
                </div>
                {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
                {error && signInFirst && (
                  <a href={`/login?next=${encodeURIComponent(code ? `/redeem?code=${code}` : "/redeem")}`} className="inline-block text-xs font-medium text-brand hover:text-primary">
                    Sign in, then come back here
                  </a>
                )}
                {notice && <p className="text-xs text-amber-300" role="status">{notice}</p>}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold py-2.5 rounded-lg transition-all text-sm"
                >
                  {busy ? "Creating…" : "Create account"}
                  {!busy && <ArrowRight className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhase("code");
                    setError("");
                    setNotice("");
                  }}
                  className="w-full text-xs text-muted hover:text-secondary pt-1"
                >
                  ← Use a different key
                </button>
              </form>
            </>
          )}

          {phase === "done" && (
            <div className="text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
              <p className="text-sm text-primary mb-1">You&apos;re all set.</p>
              {savedZone && (
                <p className="text-xs text-secondary mb-1">
                  Your company&apos;s time zone is set to {savedZone}. You can change it in Settings.
                </p>
              )}
              <p className="text-xs text-muted">Taking you to your workspace…</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function RedeemPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-base flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-brand" />
        </div>
      }
    >
      <RedeemInner />
    </Suspense>
  );
}
