"use client";

import { useEffect, useState, useCallback } from "react";
import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import { useToast } from "@/components/ui/toast";
import { isSignedOut } from "@/lib/finance/getJson";
import { ShieldCheck, XCircle, CheckCircle2, RefreshCw } from "lucide-react";

/**
 * Ledger integrity.
 *
 * THE PAGE MUST NEVER SHOW GREEN WHEN IT DOES NOT KNOW.
 *
 * That sounds obvious and it is the entire reason this page exists. Every company has backups; almost none
 * can tell you whether a restore actually worked. The failure is never "the backup was missing" — it is
 * that the restore ran, the app came up, everyone exhaled, and the ledger came back subtly wrong. Nothing
 * announces it. The pages render. The numbers look like numbers.
 *
 * So a check that could not RUN is rendered as loudly as a check that FAILED. An unverified ledger is not a
 * healthy ledger — it is an unknown one, and on this screen those must never look the same.
 */

type Check = { check_name: string; passed: boolean; detail: string };

/** No answer at all reached the page: the only case where the connection is the likely cause. */
const RERUN_HINT = "Check your connection and re-run it.";
/** A server error with no sentence of its own, such as a gateway page (cross-examination 2026-12-24: it was blamed on
 *  the connection). */
const SERVER_DOWN_HINT = "The server had a problem. Re-run it in a moment.";
/** A refusal with no sentence of its own (cross-exam 2026-12-24: a 401 or 403 read as "the server had a problem"). */
const SIGNED_OUT_HINT = "Your sign-in has ended. Sign in again, then re-run it.";
const REFUSED_HINT = "The server refused to run it for this account.";
/** An answer that arrived but could not be read as a list of checks. */
const UNREADABLE_HINT = "The server sent an answer that could not be read. Re-run it in a moment.";
/** The route's failure is the database refusing the check, which a re-run rarely cures; the reason is in its logs. */
const SERVER_HINT = "The server logged the reason. If a re-run fails the same way, that reason needs fixing first.";

export default function IntegrityPage() {
  const toast = useToast();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Resolves true only when the checks actually ran. A dropped connection or an answer that is not JSON is caught here,
  // so Re-run never leaves the last results on screen as if they were fresh, and never toasts "complete" over a failure
  // (finance review 2026-12-24).
  const run = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fetch("/api/finance/integrity");
      const j = await res.json().catch(() => null);
      if (!res.ok || !j || j.error || !Array.isArray(j.checks)) {
        setChecks(null);
        setError(
          // Signed out first: the routes' own 401 sentence ("Not authenticated.") says nothing about what to do.
          isSignedOut(res.status, j) ? SIGNED_OUT_HINT
          : typeof j?.error === "string" ? j.error
          : res.ok ? UNREADABLE_HINT
          : res.status >= 400 && res.status < 500 ? REFUSED_HINT
          : SERVER_DOWN_HINT,
        );
        return false;
      }
      setError(null);
      setChecks(j.checks);
      // An empty list ran nothing: it is said on the page below and never toasted as complete.
      return j.checks.length > 0;
    } catch {
      setChecks(null);
      setError(RERUN_HINT);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const failed = (checks ?? []).filter((c) => !c.passed);
  const allPass = checks != null && checks.length > 0 && failed.length === 0;

  return (
    <>
      <TopBar title="Ledger integrity" />
      <FinanceNav />
      <main className="mx-auto max-w-3xl px-4 py-6 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ShieldCheck size={18} /> Is the ledger sound?
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Run this after restoring a backup, and on a schedule. Every check below asserts something that
              should be <strong>impossible</strong> — the database already enforces it. If one fails,
              something has bypassed those guarantees, and you want to know today rather than at year-end.
            </p>
          </div>
          <button
            onClick={() => {
              void run().then((ran) => {
                if (ran) toast.success("Integrity check complete");
              });
            }}
            disabled={busy}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-40"
          >
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> Re-run
          </button>
        </div>

        {/* A check that could not RUN is not a check that PASSED. Rendered as loudly as a failure. */}
        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <strong>The integrity check could not run.</strong>{" "}
            {/* The route's own sentence restates the heading, so it is not said twice (supervisor 2026-12-24). */}
            {/^the integrity check could not run/i.test(error) ? SERVER_HINT : error}
            <p className="mt-1">
              This is <strong>not</strong> a pass. An unverified ledger is not a healthy ledger — it is an
              unknown one.
            </p>
          </div>
        )}

        {checks != null && checks.length === 0 && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <strong>The check ran but returned no checks, so nothing was verified.</strong> This is <strong>not</strong> a pass.
          </div>
        )}

        {failed.length > 0 && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            <div className="font-semibold">
              {failed.length} {failed.length === 1 ? "check has" : "checks have"} failed. Do not trade on
              this ledger.
            </div>
            <p className="mt-1">
              Restore an earlier snapshot and check again. <strong>Do not post a balancing entry</strong> to
              make this page go green — that would make the <em>check</em> pass while leaving the corruption
              in place, which is the worst outcome available: an invisible problem wearing a green tick.
            </p>
          </div>
        )}

        {allPass && (
          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="font-semibold">All {checks!.length} checks pass.</div>
            <p className="mt-1">
              The trial balance balances, every entry balances on its own, no lines are orphaned, closed
              periods are untouched, and the audit trail is intact.
            </p>
          </div>
        )}

        <ul className="space-y-2">
          {(checks ?? []).map((c) => (
            <li
              key={c.check_name}
              className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                c.passed ? "border-neutral-200" : "border-red-300 bg-red-50"
              }`}
            >
              {c.passed ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
              )}
              <div>
                <div className={`font-medium ${c.passed ? "" : "text-red-800"}`}>{c.check_name}</div>
                {/* The database wrote this sentence, and it names the consequence, not just the fault. */}
                <p className={`mt-0.5 text-xs ${c.passed ? "text-neutral-600" : "text-red-800"}`}>
                  {c.detail}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
