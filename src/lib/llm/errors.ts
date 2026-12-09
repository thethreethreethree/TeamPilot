import "server-only";

/**
 * Structured LLM error types. The provider layer (deepseek.ts, anthropic.ts)
 * throws one of these so callers can distinguish:
 *   - timeout vs auth vs rate-limit vs server-error vs network
 *
 * Previously every failure was a generic `Error` and the route layer returned a
 * generic 500 — the operator couldn't tell why a call failed. Audit Tier 2 #9.
 */

export type LlmErrorKind =
  | "timeout"
  | "rate_limit"
  | "auth"
  | "invalid_request"
  // The SELECTED provider rejected the configured MODEL (renamed, deprecated,
  // not-found) — distinct from a bad prompt. Same-provider retry is hopeless,
  // but the OTHER provider uses its own model, so this failover-cascades where
  // a generic invalid_request does not. Added 2026-07-25 after DeepSeek renamed
  // deepseek-chat → deepseek-v4-* and every AI tool went down at once with no
  // fallback (the 400 classified as invalid_request, which doesn't cascade).
  | "model_unavailable"
  | "server"
  | "network"
  | "quota" // 402 Payment Required / insufficient balance — non-retryable
  | "unknown";

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly status?: number;
  readonly provider: string;
  readonly retryable: boolean;
  readonly rawBody?: string;

  constructor(args: {
    kind: LlmErrorKind;
    message: string;
    provider: string;
    status?: number;
    rawBody?: string;
    retryable?: boolean;
  }) {
    super(args.message);
    this.name = "LlmError";
    this.kind = args.kind;
    this.status = args.status;
    this.provider = args.provider;
    this.rawBody = args.rawBody;
    this.retryable =
      args.retryable ??
      (args.kind === "timeout" ||
        args.kind === "rate_limit" ||
        args.kind === "network" ||
        args.kind === "server");
  }
}

/** Classify an HTTP response status into an LlmErrorKind. */
export function classifyStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 403) return "auth";
  // 402 from OpenAI-compatible APIs (DeepSeek) means insufficient balance
  // or account-level payment block. Distinct from auth — the key is fine,
  // the account just can't pay. Retrying won't help; tell the user clearly.
  if (status === 402) return "quota";
  if (status === 429) return "rate_limit";
  if (status === 400 || status === 422) return "invalid_request";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "server";
  return "unknown";
}

/**
 * True when an error BODY indicates the provider rejected the MODEL itself
 * (renamed / deprecated / not-found) rather than the prompt. Kept deliberately
 * TIGHT so a normal bad-prompt 400 (which must NOT cascade — the other provider
 * would fail identically) is never misread as a model error.
 *
 * Real examples this must catch:
 *   DeepSeek: "supported API model names are deepseek-v4-pro or deepseek-v4-flash"
 *   OpenAI-compat: "The model `x` does not exist" / "model not found"
 *   Anthropic: "model: <name> not found" (404)
 */
export function isModelUnavailableBody(body: string | undefined | null): boolean {
  if (!body) return false;
  const b = body.toLowerCase();
  return (
    /supported\s+(api\s+)?model\s+names?/.test(b) ||
    /\bmodel\b[^.]{0,40}\b(not\s+found|does\s+not\s+exist|is\s+not\s+available|no\s+longer\s+available|unavailable|deprecated|is\s+invalid|not\s+supported|unsupported)\b/.test(
      b
    ) ||
    /\b(unknown|unsupported|invalid|deprecated)\s+model\b/.test(b)
  );
}

/**
 * Status + body classification. Only diverges from classifyStatus for the
 * model-rejection case: a 400/404/422 whose body names a MODEL problem becomes
 * "model_unavailable" (which failover-cascades) instead of "invalid_request"
 * (which doesn't). Everything else is unchanged.
 */
export function classifyStatusWithBody(
  status: number,
  body: string | undefined | null
): LlmErrorKind {
  const base = classifyStatus(status);
  if (
    (base === "invalid_request" || status === 404) &&
    isModelUnavailableBody(body)
  ) {
    return "model_unavailable";
  }
  // A bare 404 with no model signal is a routing/endpoint error, not auth/quota.
  if (status === 404 && base === "unknown") return "invalid_request";
  return base;
}

/**
 * THE PROVIDER IS DOWN, NOT THIS REQUEST (2026-10-02). The single verdict for "the AI provider is failing for
 * everyone": it timed out, answered 5xx, or could not be reached. Two consumers act on it, and both call THIS
 * (CLAUDE.md §2.2), never re-derive it:
 *  - providerHealth (deepseek.ts) counts these to stop calling a provider that is not answering;
 *  - the pitch worker gives the attempt back instead of spending one, so an outage longer than the backoff
 *    schedule does not turn every pitch recorded during it into a terminal `failed`.
 *
 * Why: on 2026-10-01 from about 19:27 UTC DeepSeek stopped answering (their status page: degraded performance).
 * Every call waited out its 45 s timeout; the every-minute cron ran into its 300 s limit on every run. Founder,
 * picker 2026-10-02: "DeepSeek only, fail fast".
 *
 * Not an outage: auth, quota (its own branch), invalid_request, model_unavailable, rate_limit, unknown. Those
 * say something about the account or the request, and the provider answered.
 */
export function isProviderOutage(err: unknown): boolean {
  return err instanceof LlmError && (err.kind === "timeout" || err.kind === "server" || err.kind === "network");
}

/**
 * The provider could not serve ANYONE: an outage (isProviderOutage) or the account out of credit (quota). Both
 * are states of the provider or the account, never a property of the item being processed, so a consumer must
 * not record them as that item's result. Used by the sales dissect so an outage does not write the 14-day
 * "attempted" backoff marker (2026-10-02: 4 such markers were written during the September out-of-credit
 * outage). The pitch worker keeps the two apart because it waits a different time for each.
 */
export function isProviderUnavailable(err: unknown): boolean {
  return isProviderOutage(err) || (err instanceof LlmError && err.kind === "quota") || isProviderKeyUnusable(err);
}

/**
 * The AI key is missing or the provider refused it (LlmError kind "auth": an unset DEEPSEEK_API_KEY throws it
 * before any request, a revoked or mistyped key comes back 401/403). Like quota, a state of the ACCOUNT, never
 * of the item being processed. Added 2026-12-10 (demo-readiness audit): with the key absent, every door pitch
 * spent its attempts and failed for good, and every sales dissect wrote its 14-day backoff marker, so fixing
 * the key did not bring them back. Consumers defer instead, bounded the same way as an outage.
 */
export function isProviderKeyUnusable(err: unknown): boolean {
  return err instanceof LlmError && err.kind === "auth";
}
