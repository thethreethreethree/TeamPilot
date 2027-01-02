import "server-only";
import { NextRequest, NextResponse } from "next/server";

/**
 * In-memory sliding-window rate limiter (audit Tier 2 #12).
 *
 * Sufficient for single-instance deployments. For horizontally-scaled
 * deployments, swap this for a Redis-backed implementation.
 *
 * Usage in an AI route handler:
 *   const limited = rateLimit(req, { id: 'ai-briefing', windowMs: 60_000, max: 10 });
 *   if (limited) return limited;
 */

const buckets = new Map<string, number[]>();

/** Garbage-collect old buckets occasionally so memory doesn't grow unbounded. */
let lastGc = Date.now();
function maybeGc(now: number) {
  if (now - lastGc < 60_000) return;
  lastGc = now;
  for (const [k, arr] of buckets) {
    const fresh = arr.filter((t) => now - t < 5 * 60_000);
    if (fresh.length === 0) buckets.delete(k);
    else buckets.set(k, fresh);
  }
}

function clientKey(req: NextRequest): string {
  // Key on the most trustworthy client identifier available, most-trustworthy first.
  //
  // Prefer x-real-ip: on Vercel the platform SETS it to the actual connecting IP — a single
  // value it controls. x-forwarded-for is a comma-list whose LEFTMOST entry is the client-supplied
  // end of the chain; keying on that alone lets an attacker append a rotating value to get a fresh
  // bucket every request. x-real-ip sidesteps that parse-the-right-element guess.
  //
  // HONESTY (§5 — this is a best-effort abuse throttle, NOT an authorization control): every
  // inbound header is only as trustworthy as the platform overwriting a client-supplied copy, and
  // this limiter is per-instance in-memory (see the file header — a horizontally-scaled deploy needs
  // Redis). The user-agent fallback is fully client-controlled and exists only so a request with no
  // IP header still lands in *some* bucket rather than a shared "anon" one. Real authorization is
  // always the RLS/gate layer; this only smooths cost/abuse spikes.
  const realIp = req.headers.get("x-real-ip");
  if (realIp?.trim()) return realIp.trim();
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0];
    if (first?.trim()) return first.trim();
  }
  return req.headers.get("user-agent")?.slice(0, 64) ?? "anon";
}

export function rateLimit(
  req: NextRequest,
  // perCaller: the id already names an authenticated caller (a user id), so the bucket is that caller's alone and
  // does not reset when their IP changes (review 2026-12-14: the per-user extension limit was user + IP).
  // peek: check the bucket without counting this request; a caller that counts only some outcomes (a refused sign-in)
  // then calls noteRateLimitHit for those (cross-exam round 71).
  args: { id: string; windowMs: number; max: number; perCaller?: boolean; peek?: boolean }
): NextResponse | null {
  const now = Date.now();
  maybeGc(now);
  const key = args.perCaller ? `${args.id}:caller` : `${args.id}:${clientKey(req)}`;
  const arr = buckets.get(key) ?? [];
  const cutoff = now - args.windowMs;
  const inWindow = arr.filter((t) => t > cutoff);
  if (inWindow.length >= args.max) {
    const earliest = inWindow[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((earliest + args.windowMs - now) / 1000)
    );
    return NextResponse.json(
      {
        // Screens show a route's error as written, so this is a sentence for a person: the bucket id is an internal name
        // ("pitch-score-backfill") that told them nothing (review 2026-12-15). The Retry-After header keeps the number.
        error: `Too many requests just now. Please try again in ${retryAfterSec} second${retryAfterSec === 1 ? "" : "s"}.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }
  if (!args.peek) inWindow.push(now);
  buckets.set(key, inWindow);
  return null;
}

/** Counts one request in a bucket checked with `peek` (cross-exam round 71). */
export function noteRateLimitHit(req: NextRequest, args: { id: string; windowMs: number; perCaller?: boolean }): void {
  const now = Date.now();
  const key = args.perCaller ? `${args.id}:caller` : `${args.id}:${clientKey(req)}`;
  const inWindow = (buckets.get(key) ?? []).filter((t) => t > now - args.windowMs);
  inWindow.push(now);
  buckets.set(key, inWindow);
}
