"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Trophy, CircleDollarSign } from "lucide-react";
import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

/**
 * NotificationBell — in-app alerts for whoever the caller is the recipient of.
 *
 * NO LONGER MANAGER-ONLY (2026-09-21). It began as the manager's bell (gamification Phase 4) and
 * still carries strong-session and deal-closed alerts to managers. It now also carries
 * `pitch_score_corrected` to the REP whose score a manager changed — the same table, the same
 * recipient-scoped RLS, no second bell. The table is still named `manager_notifications`, which is
 * now narrower than its contents; 0257 says why renaming it was not worth the blast radius. Opens a dropdown with strong-session /
 * deal-closed alerts, each linking to the session; mark-all-read. Alerts arrive LIVE via Supabase Realtime (founder
 * 2026-09-04): the bell subscribes to new manager_notifications INSERTs for the caller and re-fetches instantly.
 * RLS (0242: recipient_id = auth.uid()) is enforced per-subscriber, so a manager only ever receives their OWN
 * alerts. A 60s poll stays as the fallback for a dropped socket.
 */

type Notif = {
  id: string;
  agent_id: string;
  session_id: string | null;
  /**
   * Every type `manager_notifications` accepts, which is the point of listing them here.
   *
   * THREE OF THESE WERE WRITTEN BEFORE THIS BELL KNEW THEM, all on 2026-09-22 — the two
   * recording types (0261) and the pattern type (0262). Each had a migration, a CHECK entry, a
   * writer and a reason, and each would have arrived here and fallen through `text()` to the
   * deal-closed branch, rendering "A rep closed a deal" for a coaching note. The row was
   * written, the bell rang, and the sentence was wrong.
   *
   * Same family as the `pattern_events` defect this build just gated: a value written that no
   * surface renders. `writer:audit` catches it at the TABLE level and cannot see this one,
   * because the table has plenty of writers — it is a new VALUE in a closed set. The cheap
   * defence is the exhaustive switch below, which a new type cannot pass without a branch.
   */
  // enum-source: manager_notifications.type
  type:
    | "strong_session"
    | "deal_closed"
    | "pitch_score_corrected"
    | "recording_comment"
    | "recording_share_requested"
    | "pattern_coached"
    | "pattern_clip_disputed"
    | "feedback_requested"
    | "training_attempted"
    | "call_ready"
    | "comment_mention"
    | "score_disputed"
    | "dispute_answered"
    | "call_scored"
    | "call_access_granted"
    | "agent_ran"
    | "call_needs_voice"
    | "forecast_due"
    | "door_pitch_failed"
    | "door_recording_lost"
    | "account_churn_risk"
    | "renewal_due"
    | "deal_back"
    | "contract_missing"
    | "contact_changed"
    | "session_needs_coaching"
    | "coaching_plan_set";
  pattern_id?: string | null;
  payload: {
    agent_name?: string | null;
    /** 0429 door_pitch_failed: the curated reason, and whether this person is the rep or a manager. */
    reason?: string;
    /** 0430 door_recording_lost: the rep's sales day. */
    local_date?: string;
    /** 0477 account_churn_risk: the customer account and when its brief was written (never its name). */
    account_id?: string;
    brief_at?: string;
    /** 0479 renewal_due: the renewal's close date the alert was sent for (the deal is deal_id). */
    close_date?: string;
    /** 0481 deal_back: when the customer engaged again (the deal is deal_id). */
    back_at?: string;
    /** 0485 contract_missing: the stage the deal was at with no contract (the deal is deal_id). */
    stage_id?: string;
    /** 0487 contact_changed: what changed on a contact of the deal (deal_id), and whether they are its champion. Ids only. */
    change?: "title" | "left";
    champion?: boolean;
    /** 0391 forecast_due: the quarter the reminder is for. */
    period?: string;
    due_day?: string;
    /** 0379 agent_ran: the deal the agent acted on. */
    deal_id?: string;
    /** 0508 agent_ran: the run waits for the recipient's approval. */
    waiting?: boolean;
    total?: number;
    band?: string;
    deal_value?: number | null;
    /** pitch_score_corrected: what a manager changed, and what the score became. */
    item_label?: string;
    qualifying?: boolean;
    /** recording_comment / recording_share_requested: which pitch, and where in it. */
    pitch_id?: string;
    timestamp_s?: number;
    excerpt?: string;
    note?: string;
    /** pattern_coached: which pattern, and which of the three manager actions it was. */
    pattern_label?: string;
    action?: "coached" | "drill_assigned" | "note";
    /** training_attempted: which scenario, and whether the attempt met its pass mark (null = no mark). */
    scenario_title?: string;
    /** 0510 coaching_plan_set: the plan's goal, first 120 characters. */
    goal?: string;
    /** comment_mention: who wrote the comment. */
    author_name?: string | null;
    /** comment_mention (0467): true when it is a reply on a thread, not a new mention. */
    reply?: boolean;
    /** call_ready: the client name the rep gave the uploaded call, if any. */
    client_label?: string | null;
    /** call_access_granted (0336): who this notice is for, and who was given access. */
    role?: "rep" | "grantee" | "manager";
    grantee_name?: string | null;
    /** RSS Phase 15b (F9.10): a colleague shared the call (no admin involved) — who shared it. */
    sharer_name?: string | null;
    /** score_disputed: the call's channel, which picks the module whose queue the alert opens. */
    channel?: string | null;
    passed?: boolean | null;
  };
  created_at: string;
  read_at: string | null;
};

function rel(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function text(n: Notif): string {
  // Addressed to the REP, in the second person, because they are the subject as well as the
  // recipient. Every other alert here is a manager reading about somebody else.
  if (n.type === "pitch_score_corrected") {
    const what = n.payload.item_label ? ` to ${n.payload.item_label}` : "";
    const total = n.payload.total != null ? ` — your score is now ${n.payload.total}` : "";
    // Said plainly, because an override can cross the 40-base line in either direction and a rep
    // whose pitch stopped counting must not learn it from a leaderboard they have fallen off.
    const counts = n.payload.qualifying === false ? ", and it no longer counts" : "";
    return `A manager made a correction${what}${total}${counts}`;
  }
  // Addressed to the rep, all three. A manager left a comment on a recording of them, asked to
  // play one to the team, or coached a pattern of theirs.
  if (n.type === "recording_comment") {
    const at = n.payload.timestamp_s != null ? ` at ${mmss(n.payload.timestamp_s)}` : "";
    return `Your manager left a comment on one of your pitches${at}`;
  }
  if (n.type === "recording_share_requested") {
    return "Your manager asked to play one of your pitches to the team";
  }
  // Gong F15.21 (0305): the rep's dispute has an answer. Addressed to the rep.
  if (n.type === "dispute_answered") {
    return `Your manager answered your score dispute${n.payload.excerpt ? `: “${n.payload.excerpt}”` : ""}`;
  }
  if (n.type === "pattern_coached") {
    const what = n.payload.pattern_label ? ` on “${n.payload.pattern_label}”` : "";
    // The action decides the verb, which is why one notification type carries three of them.
    if (n.payload.action === "drill_assigned") return `Your manager assigned you a drill${what}`;
    if (n.payload.action === "coached") return `Your manager coached you${what}`;
    return `Your manager left you a note${what}`;
  }

  const who = n.payload.agent_name || "A rep";
  // THE ONE THAT POINTS BACK. Every other rep-related alert here is addressed to the rep; this
  // one is a manager being told a rep disagrees with the scorer about a specific moment.
  if (n.type === "pattern_clip_disputed") {
    const what = n.payload.pattern_label ? ` on “${n.payload.pattern_label}”` : "";
    return `${who} says a clip looks wrong${what}`;
  }
  // Gong F15.21 (0305): a rep disputed a score — to their managers.
  if (n.type === "score_disputed") {
    return `${who} disputed a score${n.payload.excerpt ? `: “${n.payload.excerpt}”` : ""}`;
  }
  // RSS F9.8 (0294): someone @mentioned this person on a recording comment.
  if (n.type === "comment_mention") {
    const by = typeof n.payload.author_name === "string" && n.payload.author_name ? n.payload.author_name : "A manager";
    // 0467: a reply on a comment thread you started or are named in.
    if (n.payload.reply === true) return `${by === "A manager" ? "Someone" : by} replied to a comment on a call`;
    return `${by} mentioned you on a call recording`;
  }
  // RSS 0289: the rep's own uploaded call has been read and is ready to open.
  if (n.type === "call_ready") {
    const label = typeof n.payload.client_label === "string" && n.payload.client_label ? ` with ${n.payload.client_label}` : "";
    return `Your uploaded call${label} is ready: transcript, review and score`;
  }
  // F3.8 (0336): an admin shared a call — with this person (grantee), or this rep's call with someone (rep).
  if (n.type === "call_access_granted") {
    const label = typeof n.payload.client_label === "string" && n.payload.client_label ? ` with ${n.payload.client_label}` : "";
    const who = typeof n.payload.grantee_name === "string" && n.payload.grantee_name ? n.payload.grantee_name : "a teammate";
    // RSS Phase 15b: a colleague's share names the colleague; an admin's grant says an admin.
    if ("sharer_name" in n.payload) {
      const sharer = typeof n.payload.sharer_name === "string" && n.payload.sharer_name ? n.payload.sharer_name : "A teammate";
      if (n.payload.role === "grantee") return `${sharer} shared a call${label} with you — open it to listen`;
      return `${sharer} shared your call${label} with ${who}`;
    }
    if (n.payload.role === "grantee") return `An admin gave you access to a call${label} — open it to listen`;
    return `An admin gave ${who} access to your call${label}`;
  }
  // Engage plan E5 (0379): an agent acted on a deal (it wrote the brief, added a to-do, ...).
  // Revenue phase 8 (0391; F22.4): today is the company's forecast due day and this person hasn't submitted this week.
  // 0429: a door pitch failed to process — the rep and their managers are told the same day (no other alert exists).
  if (n.type === "door_pitch_failed") {
    const reason = typeof n.payload.reason === "string" ? ` ${n.payload.reason}` : "";
    const who = typeof n.payload.agent_name === "string" && n.payload.agent_name ? n.payload.agent_name : "A rep";
    return n.payload.role === "rep" ? `A door pitch you recorded couldn't be processed.${reason}` : `${who}'s door pitch couldn't be processed.${reason}`;
  }
  // 0430: a recording was lost on the phone (nothing reached the server).
  if (n.type === "door_recording_lost") {
    const who = typeof n.payload.agent_name === "string" && n.payload.agent_name ? n.payload.agent_name : "A rep";
    return n.payload.role === "rep"
      ? "A door recording on your phone saved no audio today. Close and reopen the door app, allow the microphone, and record the next pitch."
      : `${who}'s phone saved a door recording with no audio today — check their next pitch arrives with sound.`;
  }
  if (n.type === "renewal_due") {
    const on = typeof n.payload.close_date === "string" ? ` on ${new Date(`${n.payload.close_date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : " within 30 days";
    return `A renewal on your deals comes up${on} — open the deal to plan it and draft the renewal email`;
  }
  if (n.type === "contract_missing") return "A deal on your list is at a stage that needs a contract, and none is recorded — open it to set the contract";
  if (n.type === "contact_changed") {
    if (n.payload.change === "left") return n.payload.champion ? "Your champion on an open deal has left the company — open the deal to find who takes their place" : "A contact on one of your open deals has left the company — open the deal to check who you're dealing with now";
    return n.payload.champion ? "Your champion on an open deal has a new title — check they can still push it through" : "A contact on one of your open deals has a new title — check they still play the same part";
  }
  if (n.type === "deal_back") return "A deal that had gone quiet is back — the customer answered. Open it to pick up where you left off";
  if (n.type === "account_churn_risk") return "A customer account on your deals now reads At risk in its newest brief — open it to see the signals behind it";
  if (n.type === "forecast_due") {
    const period = typeof n.payload.period === "string" ? ` for ${n.payload.period.replace("-", " ")}` : "";
    // The day it's due (review 2026-11-27: some companies are reminded the evening before).
    const due = typeof n.payload.due_day === "string" ? new Date(`${n.payload.due_day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }) : "today";
    return `Your forecast${period} is due ${typeof n.payload.due_day === "string" ? `on ${due}` : due} — open the forecast board and submit your Commit and Best case`;
  }
  // Engage plan E6 (0387): a call an outside tool uploaded for this rep waits for them to pick their voice.
  if (n.type === "call_needs_voice") {
    const label = typeof n.payload.client_label === "string" && n.payload.client_label ? ` (${n.payload.client_label})` : "";
    return `A call was added for you${label} — open it, confirm the customer knew it was recorded, and pick your voice to score it`;
  }
  if (n.type === "agent_ran") {
    const agent = typeof n.payload.agent_name === "string" ? n.payload.agent_name : "An agent";
    // 0508 (C-AI-26): a run waiting for its owner's approval.
    if (n.payload.waiting === true) return `${agent} is waiting for your approval on a deal — open Engage › Agents to approve or decline`;
    return `${agent} acted on a deal — open it to see what changed`;
  }
  // F15.13 (0332): the AI's score for the rep's own phone/video call has landed.
  if (n.type === "call_scored") {
    const label = typeof n.payload.client_label === "string" && n.payload.client_label ? ` with ${n.payload.client_label}` : "";
    const total = typeof n.payload.total === "number" ? ` ${n.payload.total} / 100` : "";
    return `Your call${label} is scored:${total} — see what went well and your next step`;
  }
  // RSS Phase 7 (0283): a rep practised a scenario this manager assigned.
  if (n.type === "training_attempted") {
    const what = n.payload.scenario_title ? ` “${n.payload.scenario_title}”` : " an assigned scenario";
    const result =
      n.payload.passed === true ? " and passed" : n.payload.passed === false ? " — not passed yet" : "";
    return `${who} practiced${what}: ${n.payload.total ?? "—"}/100${result}`;
  }
  // RSS Phase 4 (0279): a rep asked this manager for feedback on a phone/video call. Lands on the session page.
  if (n.type === "feedback_requested") {
    return `${who} asked for your feedback on a call${n.payload.excerpt ? `: “${n.payload.excerpt}”` : ""}`;
  }
  if (n.type === "strong_session") return `${who} ran a strong session — ${n.payload.total ?? ""} points`;
  // 0495 (C-ENAB-14): a session scored in the rubric's lowest band.
  // 0510 (C-ENAB-40): a manager set this rep a coaching plan.
  // A manager sets the plan, so a missing name reads "Your manager", never the rep fallback (review 2026-12-14).
  if (n.type === "coaching_plan_set") return `${n.payload.agent_name || "Your manager"} set you a coaching plan${n.payload.goal ? `: “${n.payload.goal}”` : ""} — open Training to see it`;
  if (n.type === "session_needs_coaching") return `${who} had a session that needs coaching — ${n.payload.total ?? ""} points`;
  if (n.type === "deal_closed") {
    const v = n.payload.deal_value;
    return `${who} closed a deal${v ? ` ($${Number(v).toLocaleString()})` : ""}`;
  }
  // EXHAUSTIVE. A new type added to the CHECK constraint and not to this file is a compile
  // error here rather than a wrong sentence in a rep's bell — which is what the three types
  // above would have been if this had stayed an unguarded fall-through.
  return assertNever(n.type);
}

/** Seconds into a recording, as the player prints them. */
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function assertNever(t: never): string {
  // Unreachable while the union matches the CHECK. If it ever runs, a row exists that this file
  // has no words for, and saying so is better than inventing them.
  console.error(`[NotificationBell] unhandled notification type: ${String(t)}`);
  return "You have a new notification";
}

/**
 * Types addressed to the REP about themselves, which get the dot rather than a glyph.
 *
 * THE DOT IS A LAW-1 DECISION, not a style one, and it is inherited rather than re-argued: the
 * `pitch_score_corrected` branch chose it because placing an icon without having opened and
 * looked at it is what that rule forbids, and no render of a candidate glyph was available. The
 * same is true of the three types added on 2026-09-22, so they join the same branch instead of
 * each acquiring a mark nobody has seen.
 */
const REP_ADDRESSED: ReadonlySet<Notif["type"]> = new Set([
  "pitch_score_corrected",
  "recording_comment",
  "recording_share_requested",
  "pattern_coached",
  "dispute_answered",
]);

/**
 * Where an alert takes you, or null when it takes you nowhere.
 *
 * A BELL THAT LINKS TO THE WRONG PLACE IS WORSE THAN ONE THAT LINKS NOWHERE, so each type names
 * its own destination rather than sharing a session-shaped default. `pattern_coached` has no
 * session at all — a pattern spans many — and before this it would have rendered as an
 * unclickable row, which is the quiet half of the same defect.
 */
function destination(n: Notif): string | null {
  // Both pattern types land on the same board; the manager reads the dispute where the pattern is.
  if (n.type === "pattern_coached" || n.type === "pattern_clip_disputed") {
    return "/dashboard/sales-coach/pattern-interrupt";
  }
  if (n.type === "recording_comment" || n.type === "recording_share_requested") {
    // The call page, where the comment renders (RemoteCallComments) — pre-Zoom review 2026-12-01. These notices carry a
    // pitch_scores id, and the door-log report card this used to open reads the `pitches` table, so every link was "This
    // pitch isn't available". The module router sends a phone/video call to Remote Sales. A recording with no call has
    // no page that shows its comments to the rep, so no link (a wrong link is worse than none).
    return n.session_id ? `/dashboard/sales-coach/${n.session_id}` : null;
  }
  // F15.21: a dispute lands on the queue of the module the call belongs to — Remote Sales → Coaching for phone/video,
  // Coach Assessment (at the dispute) for a door pitch. Never the other module's queue, which would not list it.
  if (n.type === "score_disputed") {
    return n.payload.channel === "phone" || n.payload.channel === "video"
      ? // At the dispute (supervisor round 3, 2026-12-24): the queue sits low on Coaching and scrolls to the anchor once loaded.
        `/dashboard/remote-sales/coaching${n.payload.pitch_id ? `#dispute-${n.payload.pitch_id}` : ""}`
      : `/dashboard/sales-coach/coach-assessment${n.payload.pitch_id ? `#dispute-${n.payload.pitch_id}` : ""}`;
  }
  // An agent's notice lands on the deal it acted on (0379).
  if (n.type === "door_recording_lost") return n.payload.role === "rep" ? "/dashboard/sales-coach/door" : "/dashboard/sales-coach/doors";
  if (n.type === "door_pitch_failed") return n.payload.pitch_id ? `/dashboard/sales-coach/doors/report-card/${n.payload.pitch_id}` : null;
  if (n.type === "forecast_due") return "/dashboard/remote-sales/pipeline?view=forecast";
  if (n.type === "coaching_plan_set") return "/dashboard/remote-sales/training";
  if (n.type === "contract_missing") return typeof n.payload.deal_id === "string" ? `/dashboard/remote-sales/pipeline?p=${n.payload.deal_id}` : null;
  if (n.type === "contact_changed") return typeof n.payload.deal_id === "string" ? `/dashboard/remote-sales/pipeline?p=${n.payload.deal_id}` : null;
  if (n.type === "deal_back") return typeof n.payload.deal_id === "string" ? `/dashboard/remote-sales/pipeline?p=${n.payload.deal_id}` : null;
  if (n.type === "renewal_due") return typeof n.payload.deal_id === "string" ? `/dashboard/remote-sales/pipeline?p=${n.payload.deal_id}` : null;
  if (n.type === "account_churn_risk") return typeof n.payload.account_id === "string" ? `/dashboard/remote-sales/accounts/${n.payload.account_id}` : null;
  if (n.type === "call_needs_voice") return n.session_id ? `/dashboard/remote-sales/calls/${n.session_id}` : null;
  if (n.type === "agent_ran") return n.payload.waiting === true ? "/dashboard/remote-sales/engage?tab=agents" : typeof n.payload.deal_id === "string" ? `/dashboard/remote-sales/pipeline?p=${n.payload.deal_id}` : null;
  // A dispute answer on a pitch with no call (a door-log pitch): its report card shows the answer.
  if (n.type === "dispute_answered" && !n.session_id) {
    return n.payload.pitch_id ? `/dashboard/sales-coach/doors/report-card/${n.payload.pitch_id}` : null;
  }
  if (!n.session_id) return null;
  // The grantee opens the read-only shared view; the rep opens their own call page (0336).
  if (n.type === "call_access_granted") return n.payload.role === "grantee" ? `/dashboard/remote-sales/shared/${n.session_id}` : `/dashboard/sales-coach/${n.session_id}`;
  // The session page, NOT /after-pitch and NOT the door-log report card. PitchScorePanel — and
  // the corrections section the rep is being sent to read — renders on
  // /dashboard/sales-coach/[id], where [id] is the session id. The door-log report card takes a
  // pitchId and belongs to a different feature that happens to share the word "pitch".
  // dispute_answered: the call page, where the answer shows under the score (the module router sends a remote call to
  // Remote Sales).
  // feedback_requested (pre-Zoom review 2026-12-01): the call page, where the manager answers — the default After-Pitch is
  // the in-person rep's debrief, with no way to reply, so the request stayed open.
  // session_needs_coaching (0495): the call page, where the manager comments and coaches.
  return n.type === "session_needs_coaching" || n.type === "pitch_score_corrected" || n.type === "call_ready" || n.type === "call_scored" || n.type === "comment_mention" || n.type === "dispute_answered" || n.type === "feedback_requested"
    ? `/dashboard/sales-coach/${n.session_id}`
    : `/dashboard/sales-coach/${n.session_id}/after-pitch`;
}

/**
 * Where the bell sits (2026-11-26). It used to be mounted only on the Scoreboard page and only for managers, so a rep never
 * saw the notices addressed to them (call ready, call scored, score corrected, dispute answered, mentions). It now lives
 * in both module shells for everyone: `align` says which way the panel opens, `tone` matches a dark sidebar.
 */
/** A followed saved search with calls since it was last opened (F12.7, 0342) — derived on read, never stored. */
type Followed = { id: string; name: string; query: string; newCount: number; newCapped: boolean };
const FOLLOW_POLL_MS = 10 * 60_000;
/** Fired by the Search page once a followed search's "seen" is recorded. */
export const FOLLOW_SEEN_EVENT = "elostate:saved-search-seen";

/** Opens the search on Remote Sales Search; `saved` tells the page which saved search to mark seen. */
export const followedHref = (f: Pick<Followed, "id" | "query">) => `/dashboard/remote-sales/search?${f.query ? `${f.query}&` : ""}saved=${encodeURIComponent(f.id)}`;

export function NotificationBell({
  align = "right",
  tone = "light",
  size = "md",
  drop = "down",
}: { align?: "left" | "right"; tone?: "light" | "dark"; size?: "md" | "sm"; drop?: "down" | "up" } = {}) {
  // Each mount its own Realtime channel (review 2026-11-26): the browser shares one Supabase client, and a second
  // channel of the same name is the first one, so a second .on() after subscribe() threw and that bell went deaf.
  const mountId = useId();
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  /** How many exist in total, so a bounded list can say so. Null = no count available. */
  const [total, setTotal] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // F12.7 (2026-11-26): searches the person follows that have new calls. Counted by the saved-searches route through
  // the person's OWN client (their reporting tree and hidden calls decide), every 10 minutes — each one runs a search.
  const [followed, setFollowed] = useState<Followed[]>([]);
  const loadFollowed = useCallback(async () => {
    try {
      const res = await fetch("/api/coach/remote/saved-searches");
      if (!res.ok) return;
      const d = (await res.json()) as { searches?: Array<{ id: string; name: string; query: string; following?: boolean; newCount?: number | null; newCapped?: boolean }> };
      if (!Array.isArray(d.searches)) return;
      // newCount null = couldn't check: not shown (never a guessed number).
      setFollowed(
        d.searches
          .filter((s) => s.following && ((s.newCount ?? 0) > 0 || s.newCapped))
          .map((s) => ({ id: s.id, name: s.name, query: s.query, newCount: s.newCount ?? 0, newCapped: !!s.newCapped })),
      );
    } catch {
      /* offline — keep the last list */
    }
  }, []);
  useEffect(() => {
    void loadFollowed();
    // A tab in the background doesn't poll; it catches up once when it's looked at again (audit 2026-12-15).
    const t = setInterval(() => {
      if (!document.hidden) void loadFollowed();
    }, FOLLOW_POLL_MS);
    // The Search page says when it has recorded a search as seen, so the bell doesn't show it again for 10 minutes.
    const onSeen = () => void loadFollowed();
    const onVisible = () => {
      if (!document.hidden) void loadFollowed();
    };
    window.addEventListener(FOLLOW_SEEN_EVENT, onSeen);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener(FOLLOW_SEEN_EVENT, onSeen);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadFollowed]);
  // The badge counts unread notices plus followed searches with new calls (each search once, however many calls).
  const badge = unread + followed.length;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/coach/gamification/notifications");
      if (!res.ok) return;
      const d = (await res.json()) as {
        notifications: Notif[];
        // `null` when the count could not be read — show no badge rather than a number the
        // server could not stand behind. Undefined is the same case from an older route.
        unread: number | null;
        total?: number | null;
      };
      setItems(d.notifications);
      setUnread(d.unread ?? 0);
      setTotal(d.total ?? null);
    } catch {
      /* offline / transient — leave the last state */
    }
  }, []);

  useEffect(() => {
    void load();
    // Fallback poll (backstop for a dropped realtime socket). Paused in a background tab; one catch-up when it's
    // looked at again (audit 2026-12-15).
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Realtime (founder 2026-09-04): push new alerts instantly. Subscribe to this manager's own notification INSERTs
  // and re-fetch on each — a re-fetch (not a payload prepend) keeps the shape + unread count consistent with the
  // poll and avoids coupling to the realtime row shape. A dropped socket is fine: the poll above is the fallback.
  useEffect(() => {
    if (!supabaseEnabled) return;
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    const supabase = createClient();
    supabase.auth
      .getUser()
      .then(({ data }) => {
        const uid = data.user?.id;
        if (cancelled || !uid) return;
        channel = supabase
          .channel(`manager-notifs:${uid}:${mountId}`)
          .on(
            "postgres_changes",
            // "*" and not "INSERT", and the difference is a whole class of alert.
            //
            // Every notification in this table used to be an insert, so INSERT was complete. The
            // correction notice (0257) is an UPSERT: a SECOND correction to the same pitch updates
            // the existing row, refreshing its timestamp and clearing read_at. Under an
            // INSERT-only subscription that second correction would never arrive live — it would
            // surface on the 60s poll, so the first correction is instant and every one after it
            // is late, which is the confusing way round.
            //
            // The cost of "*" is that mark-all-read now echoes back one extra re-fetch, since it
            // updates read_at on rows this subscriber owns. One fetch, no loop — the re-fetch
            // writes nothing — and it keeps the unread badge honest if two tabs are open.
            { event: "*", schema: "public", table: "manager_notifications", filter: `recipient_id=eq.${uid}` },
            () => void load(),
          )
          .subscribe((status) => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              // eslint-disable-next-line no-console
              console.warn(`[notifications] realtime ${status} — falling back to the poll`);
            }
          });
      })
      .catch(() => {
        /* realtime unavailable → the poll covers it */
      });
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [load, mountId]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const post = useCallback(async (body: { all: true } | { ids: string[] }) => {
    try {
      await fetch("/api/coach/gamification/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      /* best-effort; the next poll reconciles */
    }
  }, []);

  /**
   * "Mark all read" — the button in the panel header. Unbounded on purpose: a person pressing a
   * button labelled *all* has said what they mean.
   */
  const markAllRead = useCallback(async () => {
    setUnread(0);
    setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    await post({ all: true });
  }, [post]);

  /**
   * MARK WHAT WAS SHOWN — the automatic one, when the panel opens.
   *
   * This used to post `{ all: true }`, and that was a real defect rather than a rough edge. The
   * list is capped at fifty; the write was not. So opening the bell marked read every unread
   * notification the recipient had, INCLUDING the ones older than the page, which the panel had
   * never displayed and had no way to display. They were consumed by a gesture that means "let me
   * look", and afterwards were indistinguishable from ones that had been read and dismissed.
   *
   * What lands here is not decoration: a clip a rep disputed, a comment on a recording, a score
   * correction. A11 — the mirror a rep cannot dispute is a judge — is the clause that makes a
   * silently-consumed dispute the wrong kind of quiet.
   *
   * "Read" now means "was shown". The badge drops by exactly what the panel displayed, so a
   * recipient with more than a page still sees a number afterwards, and the rest keep waiting.
   */
  const markShownRead = useCallback(async () => {
    const ids = items.filter((n) => n.read_at === null).map((n) => n.id);
    // `{ ids: [] }` is a 400 — the body schema requires at least one — and there is nothing to
    // say anyway.
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    setUnread((u) => Math.max(0, u - ids.length));
    setItems((prev) => prev.map((n) => (n.read_at === null ? { ...n, read_at: now } : n)));
    await post({ ids });
  }, [items, post]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o);
          if (!open && unread > 0) void markShownRead();
        }}
        aria-label={`Notifications${badge > 0 ? ` (${badge} unread)` : ""}`}
        className={`relative rounded-lg ${size === "sm" ? "p-1" : "p-2"} ${tone === "dark" ? "text-white/60 hover:bg-white/5 hover:text-white" : "text-secondary hover:bg-surface-raised hover:text-primary"}`}
      >
        <Bell size={size === "sm" ? 14 : 18} />
        {badge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </button>

      {open && (
        <div className={`absolute ${align === "left" ? "left-0" : "right-0"} ${drop === "up" ? "bottom-full mb-2" : "mt-2"} z-50 max-h-96 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-default bg-surface shadow-lg`}>
          <div className="flex items-center justify-between border-b border-default px-3 py-2">
            <span className="text-sm font-semibold text-primary">Notifications</span>
            {items.length > 0 && (
              <button onClick={markAllRead} className="text-xs text-muted hover:text-primary">
                Mark all read
              </button>
            )}
          </div>
          {typeof total === "number" && total > items.length && (
            // A bounded list that cannot say it is bounded is a list claiming to be the whole
            // set. Shown as a header line rather than a footer because the panel scrolls and a
            // footer would sit below fifty rows nobody scrolls past.
            <p className="border-b border-default px-3 py-1.5 text-[11px] text-muted">
              Showing the {items.length} most recent of {total}.
            </p>
          )}
          {followed.length > 0 && (
            <div className="border-b border-default" aria-label="Searches you follow">
              <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Searches you follow</p>
              {followed.map((f) => (
                <Link
                  key={f.id}
                  href={followedHref(f)}
                  // The search page records it seen; drop it here now rather than at the next 10-minute poll (which
                  // brings it back if that record failed).
                  onClick={(e) => {
                    setOpen(false);
                    setFollowed((xs) => xs.filter((x) => x.id !== f.id));
                    // Already on Search: a client navigation wouldn't remount the page, so its filters and "seen" would
                    // never run (review 2026-11-26). Load the page fresh instead.
                    if (window.location.pathname === "/dashboard/remote-sales/search") {
                      e.preventDefault();
                      window.location.assign(followedHref(f));
                    }
                  }}
                  className="block px-3 py-2 hover:bg-surface-raised"
                >
                  <p className="text-sm leading-snug text-primary">
                    {f.newCapped ? `${f.newCount}+` : f.newCount} new {f.newCount === 1 && !f.newCapped ? "call matches" : "calls match"} “{f.name}”
                  </p>
                  <p className="mt-0.5 text-xs text-muted">Opening the search clears this.</p>
                </Link>
              ))}
            </div>
          )}
          {items.length === 0 ? (
            followed.length > 0 ? null : <div className="px-3 py-6 text-center text-sm text-muted">No notifications yet.</div>
          ) : (
            items.map((n) => {
              const inner = (
                <div className={`flex items-start gap-2.5 px-3 py-2.5 ${n.read_at === null ? "bg-primary/5" : ""}`}>
                  {/*
                    A DOT for the correction, not a glyph. Every icon in this file is a graphic
                    asset, and placing a new one without having opened and looked at it is exactly
                    what LAW 1 forbids — a mark that renders invisibly against its own ground is
                    the failure that rule exists for, and no render of a candidate glyph was
                    available here. A token-coloured dot is styling, carries the same severity
                    signal, and is inspectable in the two theme blocks it uses.
                  */}
                  {/* session_needs_coaching (0495) takes the dot too: a trophy would celebrate a low score. */}
                  {REP_ADDRESSED.has(n.type) || n.type === "session_needs_coaching" ? (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" aria-hidden />
                  ) : (
                    <span className={`mt-0.5 ${n.type === "deal_closed" ? "text-emerald-500" : "text-amber-500"}`}>
                      {n.type === "deal_closed" ? <CircleDollarSign size={16} /> : <Trophy size={16} />}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-primary">{text(n)}</p>
                    <p className="mt-0.5 text-xs text-muted">{rel(n.created_at)}</p>
                  </div>
                </div>
              );
              const href = destination(n);
              return href ? (
                <Link key={n.id} href={href} onClick={() => setOpen(false)} className="block border-b border-default last:border-b-0 hover:bg-surface-raised">
                  {inner}
                </Link>
              ) : (
                <div key={n.id} className="border-b border-default last:border-b-0">{inner}</div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
