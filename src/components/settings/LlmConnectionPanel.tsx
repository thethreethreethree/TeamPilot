"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Plug,
  XCircle,
  Zap,
} from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * LLM connection status panel.
 *
 * Why this is its own panel — and why it renders in demo mode too:
 *
 *   The user explicitly wants to verify the DeepSeek key works END TO END
 *   before flipping any feature on. Hiding this behind a Supabase gate
 *   would force them to wire two things at once, which is exactly the
 *   coupling the constitution warns against (§1.5 holistic = trace
 *   ripple effects, but don't pre-couple unrelated systems). So this
 *   panel works regardless of Supabase configuration.
 *
 *   The state machine is intentionally simple:
 *     idle  → user hasn't tested yet
 *     loading → POST /api/llm/ping in flight
 *     ok    → green, shows model + latency + tokens
 *     fail  → red, shows the structured error kind so the user can act
 *
 *   Note: every "Run test" click spends a token. We rate-limit on the
 *   server to 6/min but additionally throttle this button locally so a
 *   nervous user mashing it can't trigger 429s either.
 */

type Capabilities = {
  llmReady: boolean;
  activeProvider: string | null;
  providers: { deepseek: boolean; anthropic: boolean };
};

type PingOk = {
  ok: true;
  provider: string;
  model: string;
  latencyMs: number;
  usage: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  } | null;
  reply: string;
};

type PingFail = {
  ok: false;
  error: string;
  kind?: string;
  status?: number;
  provider?: string;
};

type PingResult = PingOk | PingFail;

export function LlmConnectionPanel() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  // A failed health read is not "no key configured" (2026-11-23): every tile would read "Not configured" and send an
  // admin hunting for keys that are there.
  const [capsFailed, setCapsFailed] = useState(false);
  const [status, setStatus] = useState<
    | { state: "idle" }
    | { state: "loading" }
    | { state: "ok"; data: PingOk }
    | { state: "fail"; data: PingFail }
  >({ state: "idle" });

  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  // Pull provider-key presence from /api/health (cheap — no token cost). Callable so a failed read offers Try again
  // instead of telling the admin to reload the page (2026-12-24).
  const readCaps = useCallback(
    () =>
      fetch("/api/health")
        .then((r) => r.json())
        .then((j) => {
          if (!j?.capabilities) throw new Error("no capabilities in /api/health");
          if (!mountedRef.current) return;
          setCaps(j.capabilities);
          setCapsFailed(false);
        })
        .catch(() => { if (mountedRef.current) setCapsFailed(true); }),
    [],
  );
  useEffect(() => { void readCaps(); }, [readCaps]);

  const runTest = async () => {
    if (status.state === "loading") return;
    setStatus({ state: "loading" });
    try {
      const res = await fetch("/api/llm/ping", { method: "POST" });
      const data = (await res.json()) as PingResult;
      if (data.ok) setStatus({ state: "ok", data });
      else setStatus({ state: "fail", data });
    } catch (err) {
      setStatus({
        state: "fail",
        data: {
          ok: false,
          error: errorText(err, "Network error."),
          kind: "network",
        },
      });
    }
  };

  const keyConfigured = caps?.providers.deepseek || caps?.providers.anthropic;

  return (
    <div className="glass-card p-6">
      <div className="flex items-center gap-2 mb-1">
        <Plug className="w-4 h-4 text-brand" />
        <h2 className="text-sm font-semibold text-primary">
          LLM connection
        </h2>
      </div>
      <p className="text-xs text-muted mb-5">
        End-to-end check of the active provider. Sends a 5-token prompt and
        reports model, latency, and token usage. Rate-limited 6/min.
      </p>

      {/* Provider matrix — what's actually configured in env */}
      <LearningHint
        as="block"
        category="Settings · LLM"
        title="Provider matrix"
        whatItIs="A live read-out of which model providers actually have a key configured in the environment, and which one is currently active."
        why="The intelligence layer runs on a real provider key — if none is set, nothing downstream can work. This shows the true state read from the server, not a hopeful assumption, so you're never debugging a feature when the real problem is a missing key."
        how="A green dot means the key is present; the 'Active' tag marks the provider requests will use. If a tile you expect reads 'Not configured', add its key to the environment and restart."
        principle="Show the real configuration, not the one you wish were loaded.">
        {capsFailed && (
          <div className="mb-3">
            <LoadFailedLine onRetry={readCaps}>
              Couldn&apos;t read which providers are configured, so the tiles below may say &ldquo;Not configured&rdquo; when a key is set.
            </LoadFailedLine>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 mb-5">
          <ProviderTile
            name="DeepSeek"
            subtitle="Primary"
            configured={!!caps?.providers.deepseek}
            active={caps?.activeProvider === "deepseek"}
          />
          <ProviderTile
            name="Anthropic"
            subtitle="Alternate"
            configured={!!caps?.providers.anthropic}
            active={caps?.activeProvider === "anthropic"}
          />
        </div>
      </LearningHint>

      {!keyConfigured && (
        <div className="rounded-lg border border-strong bg-surface-raised p-3 mb-4 flex gap-3">
          <AlertTriangle
            aria-hidden
            className="w-4 h-4 text-yellow-400 flex-shrink-0 mt-0.5"
          />
          <div className="text-xs text-secondary leading-relaxed">
            No AI provider is connected, so the AI features are off. EloState manages the
            provider connection — contact EloState support.
          </div>
        </div>
      )}

      {/* Single-provider / no-failover warning (2026-07-25): the provider cascade
          (auth/quota/model_unavailable → the other provider) can only fire when BOTH
          keys are set. With one, any DeepSeek outage — a renamed model, an auth/quota
          block — takes every AI feature down with no automatic fallback. Surfaced here
          so the resilience gap is visible where an operator checks the connection. */}
      {keyConfigured &&
        !(caps?.providers.deepseek && caps?.providers.anthropic) && (
          <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/[0.06] p-3 mb-4 flex gap-3">
            <AlertTriangle
              aria-hidden
              className="w-4 h-4 text-yellow-400 flex-shrink-0 mt-0.5"
            />
            <div className="text-xs text-secondary leading-relaxed">
              <span className="font-semibold text-primary">
                Single provider — no failover.
              </span>{" "}
              Only{" "}
              <span className="text-brand font-mono">
                {caps?.providers.deepseek ? "DeepSeek" : "Anthropic"}
              </span>{" "}
              is configured. If it has an outage, an auth/quota block, or a
              renamed model, every AI feature pauses until it recovers — there is no
              automatic fallback to a second provider. EloState manages the provider
              connections.
            </div>
          </div>
        )}

      {/* Action row */}
      <div className="flex items-center gap-3">
        <LearningHint
          as="inline-block"
          category="Settings · LLM"
          title="Run test"
          whatItIs="Sends one real 5-token prompt to the active provider and reports back the model, round-trip latency, and token usage — a genuine end-to-end check, not a config lint."
          why="A key that looks present can still fail for real reasons: wrong value, no balance, a blocked network. This proves the whole path works before you switch a feature on, so you find out here instead of when a user does."
          how="Click it and read the result panel. Green means connected; a red failure names the exact kind (auth, quota, rate-limit…) with a specific next step. Each click spends a token, and it's rate-limited to 6/min."
          principle="Verify the real path end-to-end — a green config field is not a working connection.">
          <button
            type="button"
            onClick={runTest}
            disabled={status.state === "loading"}
            className="inline-flex items-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-60 disabled:cursor-not-allowed text-[#09090B] text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            {status.state === "loading" ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Testing…
              </>
            ) : (
              <>
                <Zap className="w-3.5 h-3.5" /> Run test
              </>
            )}
          </button>
        </LearningHint>
        {status.state === "idle" && (
          <span className="text-xs text-muted">
            Click to send one ping to the provider.
          </span>
        )}
      </div>

      {/* Result */}
      {status.state === "ok" && (
        <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <p className="text-sm font-semibold text-emerald-300">
              Connected
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <Row label="Provider" value={status.data.provider} mono />
            <Row label="Model" value={status.data.model} mono />
            <Row label="Latency" value={`${status.data.latencyMs} ms`} mono />
            {status.data.usage?.totalTokens != null && (
              <Row
                label="Tokens"
                value={`${status.data.usage.totalTokens} (in ${
                  status.data.usage.promptTokens ?? "?"
                }, out ${status.data.usage.completionTokens ?? "?"})`}
                mono
              />
            )}
            <Row
              label="Reply"
              value={status.data.reply || "(empty)"}
              span={2}
            />
          </dl>
        </div>
      )}

      {status.state === "fail" && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/5 p-4">
          <div className="flex items-center gap-2 mb-3">
            <XCircle className="w-4 h-4 text-red-400" />
            <p className="text-sm font-semibold text-red-300">
              Test failed
            </p>
          </div>
          <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1.5 text-xs">
            {status.data.kind && (
              <Row label="Kind" value={status.data.kind} mono />
            )}
            {status.data.status && (
              <Row label="HTTP" value={String(status.data.status)} mono />
            )}
            {status.data.provider && (
              <Row label="Provider" value={status.data.provider} mono />
            )}
            <Row label="Message" value={status.data.error} />
          </dl>
          <p className="text-[11px] text-muted mt-3 leading-relaxed">
            {hintFor(status.data.kind)}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Subcomponents ────────────────────────────────────────────────

function ProviderTile({
  name,
  subtitle,
  configured,
  active,
}: {
  name: string;
  subtitle: string;
  configured: boolean;
  active: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-3 transition-colors ${
        active
          ? "border-brand bg-ember-400/8"
          : configured
          ? "border-default bg-surface-raised"
          : "border-default bg-surface-raised opacity-60"
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-1.5">
          <Cpu
            className={`w-3.5 h-3.5 ${
              active ? "text-brand" : "text-muted"
            }`}
          />
          <p className="text-xs font-semibold text-primary">{name}</p>
        </div>
        {active && (
          <span className="text-[9px] uppercase tracking-widest text-brand font-bold">
            Active
          </span>
        )}
      </div>
      <p className="text-[10px] text-muted">{subtitle}</p>
      <div className="flex items-center gap-1.5 mt-2">
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            configured ? "bg-emerald-400" : "bg-muted"
          }`}
        />
        <span className="text-[10px] text-secondary">
          {configured ? "Key configured" : "Not configured"}
        </span>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
  span,
}: {
  label: string;
  value: string;
  mono?: boolean;
  span?: number;
}) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd
        className={`text-secondary ${mono ? "font-mono" : ""} ${
          span === 2 ? "col-span-1" : ""
        }`}
      >
        {value}
      </dd>
    </>
  );
}

// Hints are written for the client reading Settings (audit 2026-12-15): the test runs on EloState's servers with
// EloState's provider keys, so the client's own network, files and billing are never the cause or the fix.
function hintFor(kind?: string): string {
  switch (kind) {
    case "auth":
      return "The provider rejected EloState's key. Contact EloState support.";
    case "quota":
      return "The provider account EloState uses needs attention. Contact EloState support.";
    case "rate_limit":
      return "The provider is limiting requests right now. Wait a minute and run the test again.";
    case "timeout":
      return "The provider didn't answer in time. Run the test again; if it keeps happening, contact EloState support.";
    case "network":
      return "EloState couldn't reach the provider. Run the test again shortly; if it keeps happening, contact EloState support.";
    case "server":
      return "The provider had an error on its side. Run the test again shortly.";
    case "invalid_request":
      return "The provider refused the request. Contact EloState support.";
    default:
      return "Run the test again; if it keeps failing, contact EloState support.";
  }
}
