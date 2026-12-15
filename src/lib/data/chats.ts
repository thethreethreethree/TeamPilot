import { createClient, supabaseEnabled } from "@/lib/supabase/client";
import { fetchAllPaged, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { loadUserContext } from "./userContext";

/**
 * Team Chat data layer.
 *
 * Phase 1 scope: topics, messages, participants, pins. All four with the
 * familiar mode discriminator so the UI handles demo / live-empty / live-data
 * the same way other surfaces do.
 *
 * Demo mode is fully usable — messages persist to localStorage so the UI is
 * reviewable end-to-end without Supabase.
 */

export type ChatTopicStatus = "open" | "closed" | "archived";

export interface ChatTopic {
  id: string;
  title: string;
  description: string | null;
  status: ChatTopicStatus;
  problemId: string | null;
  createdBy: string | null;
  createdAt: string;
  closedAt: string | null;
  closedBy: string | null;
  closeSummary: string | null;
  closeDurability: "held" | "reopened" | "partial" | "unknown" | null;
  tags: string[];
  participantCount: number;
  messageCount: number;
  lastMessageAt: string | null;
  /** Conversational Coach v1 opt-in flag — see migration 0019.
   *  Defaults to false; topics created before 0019 backfill to false. */
  coachEnabled: boolean;
  /** Lockable 2-person topics (migration 0071). When true, only the two
   *  participants (humans) can see/enter the topic; even admins can't.
   *  The System still reads it (service-role) — disclosed in the UI. */
  locked: boolean;
}

export interface ChatMessage {
  id: string;
  topicId: string;
  authorId: string | null;
  authorName: string;
  /** User-chosen avatar background color (hex). NULL → palette default
   *  computed by the renderer from the author id. */
  authorAvatarColor: string | null;
  /** User-chosen avatar initials (1–3 chars). NULL → derived from name. */
  authorAvatarInitials: string | null;
  kind: "message" | "system" | "summary" | "voice" | "attachment";
  body: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  replyToId: string | null;
  aiAssisted: boolean;
  createdAt: string;
  /** When the message was last edited (null/undefined = never).
   *  Drives the always-visible "(edited)" label. Migration 0068 /
   *  queue #8. Optional so demo/optimistic constructors needn't set
   *  it; the live fetchMessages path always populates it. */
  editedAt?: string | null;
  pinned: boolean;
}

export interface ChatParticipant {
  userId: string;
  name: string;
  role: "admin" | "member" | "observer";
  joinedAt: string;
  leftAt: string | null;
  messageCount: number;
  lastSeenAt: string | null;
}

export type ChatsMode =
  | "demo-fixtures"
  | "live-empty"
  | "live-data"
  // F2 (2026-07-03): a READ ERROR is NOT "empty". Distinguishing them is what
  // stops a failed query masquerading as "you have no chats" / data loss
  // (§3.4, A14). The UI renders this as an honest error, not the empty state.
  | "live-error";

// The product surface a topic belongs to (migration 0076). Sales Coach
// team chat and the Elostate main chat are kept separate by this scope.
export type ChatScope = "elostate" | "sales_coach";

// ─── Demo fixtures + localStorage state ──────────────────────

const STORAGE_KEY = "execos.chat.v1";

interface DemoState {
  topics: ChatTopic[];
  messages: Record<string, ChatMessage[]>;
  participants: Record<string, ChatParticipant[]>;
}

const DEMO_USER_ID = "demo-current-user";
const DEMO_USER_NAME = "You (Demo)";

const seedDemoState = (): DemoState => ({
  topics: [
    {
      id: "demo-topic-finance",
      title: "Tracking Q3 financial growth",
      description:
        "Working group monitoring revenue, runway, and forecast accuracy heading into the board update.",
      status: "open",
      problemId: null,
      createdBy: "demo-cfo",
      createdAt: "2025-05-29T09:00:00Z",
      closedAt: null,
      closedBy: null,
      closeSummary: null,
      closeDurability: null,
      tags: ["finance", "board", "Q3"],
      participantCount: 4,
      messageCount: 5,
      lastMessageAt: "2025-05-31T15:32:00Z",
      coachEnabled: false,
      locked: false,
    },
    {
      id: "demo-topic-bottleneck",
      title: "Payment gateway integration — root cause",
      description:
        "Cross-team conversation to surface why the gateway integration has been blocked three weeks running.",
      status: "open",
      problemId: null,
      createdBy: "demo-coo",
      createdAt: "2025-05-30T10:15:00Z",
      closedAt: null,
      closedBy: null,
      closeSummary: null,
      closeDurability: null,
      tags: ["engineering", "operations"],
      participantCount: 3,
      messageCount: 3,
      lastMessageAt: "2025-05-31T11:10:00Z",
      coachEnabled: false,
      locked: false,
    },
    {
      id: "demo-topic-resolved",
      title: "Approval workflow redesign",
      description:
        "Closed — landed the single-owner-per-approval model. Cycle time dropped from 3d to 18h.",
      status: "closed",
      problemId: null,
      createdBy: "demo-coo",
      createdAt: "2025-04-10T09:00:00Z",
      closedAt: "2025-05-08T14:00:00Z",
      closedBy: "demo-coo",
      closeSummary:
        "Assigned a single owner for cross-team approvals with a 24-hour SLA. Validated by reduced cycle time across four weeks.",
      closeDurability: "held",
      tags: ["operations", "approvals"],
      participantCount: 5,
      messageCount: 4,
      lastMessageAt: "2025-05-08T14:00:00Z",
      coachEnabled: false,
      locked: false,
    },
  ],
  messages: {
    "demo-topic-finance": [
      {
        id: "m1",
        topicId: "demo-topic-finance",
        authorId: "demo-cfo",
        authorName: "Sarah Kim (CFO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Kicking this off ahead of the board update. I want us to track three numbers: MRR, runway, and the gap between forecast and actuals.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-05-29T09:01:00Z",
        pinned: true,
      },
      {
        id: "m2",
        topicId: "demo-topic-finance",
        authorId: "demo-ceo",
        authorName: "Alex Park (CEO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Agreed. I'd also like us to be explicit about which assumptions in the forecast we are still confident in versus which ones we are not.",
        mediaUrl: null,
        mediaType: null,
        replyToId: "m1",
        aiAssisted: false,
        createdAt: "2025-05-29T09:14:00Z",
        pinned: false,
      },
      {
        id: "m3",
        topicId: "demo-topic-finance",
        authorId: "demo-vp",
        authorName: "Marcus Chen (VP Ops)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "From an ops standpoint, the biggest swing factor is cloud-cost. April came in 12% over forecast. I have a write-up.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-05-30T10:22:00Z",
        pinned: true,
      },
      {
        id: "m4",
        topicId: "demo-topic-finance",
        authorId: "demo-cfo",
        authorName: "Sarah Kim (CFO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "summary",
        body: "Summary so far (System's read — confirm or correct):\n• Tracking three metrics: MRR, runway, forecast-actuals gap.\n• CEO requested explicit assumption flagging.\n• Cloud-cost is the highest-impact open variable (April +12%).",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: true,
        createdAt: "2025-05-30T11:00:00Z",
        pinned: false,
      },
      {
        id: "m5",
        topicId: "demo-topic-finance",
        authorId: "demo-current-user",
        authorName: "You (Demo)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Confirmed. I'll add a fourth metric: gross margin trend. Worth tracking alongside runway.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: true,
        createdAt: "2025-05-31T15:32:00Z",
        pinned: false,
      },
    ],
    "demo-topic-bottleneck": [
      {
        id: "b1",
        topicId: "demo-topic-bottleneck",
        authorId: "demo-coo",
        authorName: "Lena Torres (COO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Gateway is now blocked three weeks running. I do not think this is a technical issue — what am I missing?",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-05-30T10:15:00Z",
        pinned: true,
      },
      {
        id: "b2",
        topicId: "demo-topic-bottleneck",
        authorId: "demo-eng",
        authorName: "James Okafor (Eng Lead)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "From engineering's side the API integration is ready. We are blocked on credentials approval from finance. Have been for 16 days.",
        mediaUrl: null,
        mediaType: null,
        replyToId: "b1",
        aiAssisted: false,
        createdAt: "2025-05-30T10:42:00Z",
        pinned: true,
      },
      {
        id: "b3",
        topicId: "demo-topic-bottleneck",
        authorId: "demo-coo",
        authorName: "Lena Torres (COO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "That is the same pattern as the approval problem we just resolved last month. Worth looking at how we solved that.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-05-31T11:10:00Z",
        pinned: false,
      },
    ],
    "demo-topic-resolved": [
      {
        id: "r1",
        topicId: "demo-topic-resolved",
        authorId: "demo-coo",
        authorName: "Lena Torres (COO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Approvals taking 3+ days across teams. Need a structural fix, not a workaround.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-04-10T09:01:00Z",
        pinned: false,
      },
      {
        id: "r2",
        topicId: "demo-topic-resolved",
        authorId: "demo-current-user",
        authorName: "You (Demo)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Proposing: single owner per approval category with 24-hour SLA. Diffusion of responsibility is what is producing the 3-day cycle.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-04-10T11:30:00Z",
        pinned: true,
      },
      {
        id: "r3",
        topicId: "demo-topic-resolved",
        authorId: "demo-cfo",
        authorName: "Sarah Kim (CFO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "message",
        body: "Concur. Will pilot in finance for two weeks before rolling.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-04-10T13:15:00Z",
        pinned: false,
      },
      {
        id: "r4",
        topicId: "demo-topic-resolved",
        authorId: "demo-coo",
        authorName: "Lena Torres (COO)",
        authorAvatarColor: null,
        authorAvatarInitials: null,
        kind: "system",
        body: "Topic closed: Assigned a single owner for cross-team approvals with a 24-hour SLA. Validated by reduced cycle time across four weeks.",
        mediaUrl: null,
        mediaType: null,
        replyToId: null,
        aiAssisted: false,
        createdAt: "2025-05-08T14:00:00Z",
        pinned: false,
      },
    ],
  },
  participants: {
    "demo-topic-finance": [
      { userId: "demo-cfo", name: "Sarah Kim (CFO)", role: "admin", joinedAt: "2025-05-29T09:00:00Z", leftAt: null, messageCount: 2, lastSeenAt: "2025-05-30T11:00:00Z" },
      { userId: "demo-ceo", name: "Alex Park (CEO)", role: "member", joinedAt: "2025-05-29T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-05-29T09:14:00Z" },
      { userId: "demo-vp", name: "Marcus Chen (VP Ops)", role: "member", joinedAt: "2025-05-29T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-05-30T10:22:00Z" },
      { userId: DEMO_USER_ID, name: DEMO_USER_NAME, role: "member", joinedAt: "2025-05-29T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-05-31T15:32:00Z" },
    ],
    "demo-topic-bottleneck": [
      { userId: "demo-coo", name: "Lena Torres (COO)", role: "admin", joinedAt: "2025-05-30T10:15:00Z", leftAt: null, messageCount: 2, lastSeenAt: "2025-05-31T11:10:00Z" },
      { userId: "demo-eng", name: "James Okafor (Eng Lead)", role: "member", joinedAt: "2025-05-30T10:15:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-05-30T10:42:00Z" },
      { userId: DEMO_USER_ID, name: DEMO_USER_NAME, role: "member", joinedAt: "2025-05-30T10:15:00Z", leftAt: null, messageCount: 0, lastSeenAt: null },
    ],
    "demo-topic-resolved": [
      { userId: "demo-coo", name: "Lena Torres (COO)", role: "admin", joinedAt: "2025-04-10T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-05-08T14:00:00Z" },
      { userId: "demo-cfo", name: "Sarah Kim (CFO)", role: "member", joinedAt: "2025-04-10T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-04-10T13:15:00Z" },
      { userId: DEMO_USER_ID, name: DEMO_USER_NAME, role: "member", joinedAt: "2025-04-10T09:00:00Z", leftAt: null, messageCount: 1, lastSeenAt: "2025-04-10T11:30:00Z" },
    ],
  },
});

function readDemoState(): DemoState {
  if (typeof window === "undefined") return seedDemoState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = seedDemoState();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return JSON.parse(raw) as DemoState;
  } catch {
    return seedDemoState();
  }
}

function writeDemoState(state: DemoState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* full/disabled — silent */
  }
}

export function resetDemoChats(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

export function demoUserId(): string {
  return DEMO_USER_ID;
}

// ─── Public fetchers ────────────────────────────────────────

// Base-table columns (guaranteed present on chat_topics once 0071/0076 ran).
const TOPIC_BASE_COLS_FULL =
  "id, title, description, status, problem_id, created_by, created_at, closed_at, closed_by, close_summary, close_durability, tags, coach_enabled, locked";
// Pre-0071/0076 subset (no scope/locked) — the deepest fallback.
const TOPIC_BASE_COLS_LEGACY =
  "id, title, description, status, problem_id, created_by, created_at, closed_at, closed_by, close_summary, close_durability, tags, coach_enabled";

/** Map a chat_topics BASE-table row to a ChatTopic. Aggregate counts live only
 *  in the chat_topic_with_counts view, so they default to 0/null here — the
 *  degraded read used when that view is broken/missing. */
function mapBaseTopicRow(row: Record<string, unknown>): ChatTopic {
  return {
    id: row.id as string,
    title: row.title as string,
    description: (row.description as string | null) ?? null,
    status: row.status as ChatTopic["status"],
    problemId: (row.problem_id as string | null) ?? null,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: row.created_at as string,
    closedAt: (row.closed_at as string | null) ?? null,
    closedBy: (row.closed_by as string | null) ?? null,
    closeSummary: (row.close_summary as string | null) ?? null,
    closeDurability: (row.close_durability as ChatTopic["closeDurability"]) ?? null,
    tags: (row.tags as string[] | null) ?? [],
    participantCount: 0,
    messageCount: 0,
    lastMessageAt: null,
    coachEnabled: (row.coach_enabled as boolean | null) ?? false,
    locked: (row.locked as boolean | null) ?? false,
  };
}

/**
 * Read topics straight from the chat_topics BASE TABLE, bypassing the
 * chat_topic_with_counts VIEW. Used ONLY when the view read fails (the view is
 * fragile — it must be rebuilt on every column change and re-set
 * security_invoker; a stale/missing view takes all of chat down while the rows
 * are perfectly fine). RLS still applies (same company scoping). Returns null
 * if the base read ALSO fails, so the caller can surface the original error.
 */
async function readTopicsFromBaseTable(
  supabase: ReturnType<typeof createClient>,
  scope: ChatScope
): Promise<{ topics: ChatTopic[]; mode: ChatsMode } | null> {
  const full = await supabase
    .from("chat_topics")
    .select(TOPIC_BASE_COLS_FULL)
    .eq("scope", scope)
    .order("created_at", { ascending: false });
  let rows = full.data as Record<string, unknown>[] | null;
  let err = full.error;
  if (err && (err as { code?: string }).code === "42703") {
    // scope/locked columns truly absent (pre-0071/0076): 'elostate' is the only
    // surface that can have rows; read unscoped without those columns.
    if (scope !== "elostate") return { topics: [], mode: "live-empty" };
    const legacy = await supabase
      .from("chat_topics")
      .select(TOPIC_BASE_COLS_LEGACY)
      .order("created_at", { ascending: false });
    rows = legacy.data as Record<string, unknown>[] | null;
    err = legacy.error;
  }
  if (err || !rows) return null;
  const topics = rows.map(mapBaseTopicRow);
  return { topics, mode: topics.length === 0 ? "live-empty" : "live-data" };
}

export async function fetchTopics(scope: ChatScope = "elostate"): Promise<{
  topics: ChatTopic[];
  mode: ChatsMode;
  // Present only when mode === "live-error": a short "code: message" the UI
  // can display so the real cause is visible, not hidden behind an empty list.
  error?: string;
}> {
  if (!supabaseEnabled) {
    return { topics: readDemoState().topics, mode: "demo-fixtures" };
  }
  const supabase = createClient();
  // chat_topic_with_counts (migration 0048) joins the aggregate columns so
  // every topic gets its real counts in one round-trip.
  const COLS =
    "id, title, description, status, problem_id, created_by, created_at, closed_at, closed_by, close_summary, close_durability, tags, coach_enabled, locked, participant_count, message_count, last_message_at";
  // Scope to the surface (Elostate vs Sales Coach, migration 0076). A transient
  // error must NOT silently widen to an unscoped read (which would mix Elostate
  // topics into the Sales Coach shell) — so on any NON-schema error we still
  // fail closed to an empty list (§1.5/§2).
  const { data, error } = await supabase
    .from("chat_topic_with_counts")
    .select(COLS)
    .eq("scope", scope)
    .order("created_at", { ascending: false });
  // RESILIENCE (2026-07-03): chat_topic_with_counts is a VIEW that must be
  // rebuilt on every chat_topics column change (and re-set security_invoker).
  // If it's stale / not-rebuilt / missing, the read above errors and ALL of
  // chat goes dark though the rows are fine (this is the outage that presented
  // as "my previous chats are gone"). On ANY view error, read the BASE TABLE
  // chat_topics directly so the chats reappear — aggregate counts, which live
  // only in the view, default to 0/null (degraded but usable; far better than
  // a blank "Could not load"). Rebuilding the view restores the counts. If the
  // base read ALSO fails, fall through and surface the original error honestly
  // (F2, below). The base read still honours RLS (same company scoping) and,
  // via its own 42703 guard, the pre-0071/0076 state — so no scope mixing.
  if (error) {
    const base = await readTopicsFromBaseTable(supabase, scope);
    if (base) return base;
  }
  // F2 (§3.4, A14): a real error is NOT emptiness. Log the actual cause
  // (diagnostic — appears in the browser console) AND return a distinct
  // live-error the UI surfaces, so a failed read never masquerades as
  // "you have no chats". Genuine no-rows (data present, length 0) still
  // falls through to live-empty below.
  if (error) {
    const code = (error as { code?: string }).code ?? "error";
    // eslint-disable-next-line no-console
    console.error(
      `[chat] fetchTopics failed scope=${scope} code=${code}: ${error.message}`
    );
    return {
      topics: [],
      mode: "live-error",
      // CWE-209: the raw Postgres code + message is logged above (diagnostic). The CLIENT-surfaced string stays
      // generic — the `live-error` MODE is what carries the error-vs-empty signal INV22 needs, so returning the
      // raw `${code}: ${error.message}` only leaks schema/relation names into an authed member's chat UI
      // (rendered at chats/page.tsx as "Could not load topics — <error>"). A generic retry string keeps the
      // honest error-vs-empty distinction without the leak.
      error: "please try again in a moment",
    };
  }
  if (!data) return { topics: [], mode: "live-empty" };

  const topics: ChatTopic[] = data.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    problemId: row.problem_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    closedBy: row.closed_by,
    closeSummary: row.close_summary,
    closeDurability: row.close_durability,
    tags: row.tags ?? [],
    participantCount: Number(row.participant_count ?? 0),
    messageCount: Number(row.message_count ?? 0),
    lastMessageAt: row.last_message_at ?? null,
    coachEnabled: row.coach_enabled ?? false,
    locked: row.locked ?? false,
  }));
  return {
    topics,
    mode: topics.length === 0 ? "live-empty" : "live-data",
  };
}

/**
 * Flip the Conversational Coach on/off for a topic.
 *
 * RLS on chat_topics already allows company members to update — we
 * gate this further in the UI to topic admins only, since the toggle
 * affects everyone's composer experience in the topic. The §4 readout
 * sees the toggle indirectly via coach_enabled at the topic level
 * (coached vs uncoached topic outcomes are the consequence measure).
 *
 * Emits a chain event so the §4 readout can attribute later outcomes
 * to "Coach was active during the conversation" rather than blanket
 * topic-level state — a topic that flips between coached and
 * uncoached during its life is a confound to track.
 */
export async function toggleCoach(
  topicId: string,
  enabled: boolean
): Promise<void> {
  if (!supabaseEnabled) return;
  const supabase = createClient();
  // RLS (topic admins only) filters a refused update to 0 rows with NO error: count them, or a refusal read as saved
  // (review 2026-12-14).
  const { data: changed, error } = await supabase
    .from("chat_topics")
    .update({ coach_enabled: enabled })
    .eq("id", topicId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!changed?.length) throw new Error("Only a topic admin can change this.");
  // Fire-and-forget audit event. Non-fatal.
  void (async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", auth.user.id)
      .maybeSingle();
    // A failed profile read drops the event like a failed insert does; say so the same way (review 2026-12-14).
    if (profileErr) console.error(`[chats] coach toggle event not saved: profile read failed: ${profileErr.message}`);
    if (!profile?.company_id) return;
    await supabase.from("events").insert({
      company_id: profile.company_id,
      actor: auth.user.id,
      kind: enabled ? "coach.enabled" : "coach.disabled",
      subject: `chat_topic:${topicId}`,
      payload: { enabled },
    }).then((r) => {
      // Review 2026-12-14: an unchecked write vanished silently; best-effort, so log, do not fail.
      if (r.error) console.error(`[chats] coach toggle event not saved: ${r.error.message}`);
    });
  })();
}

export async function fetchTopic(id: string): Promise<ChatTopic | null> {
  if (!supabaseEnabled) {
    return readDemoState().topics.find((t) => t.id === id) ?? null;
  }
  const supabase = createClient();
  // Same view migration (0048) — single-row variant.
  const { data, error } = await supabase
    .from("chat_topic_with_counts")
    .select(
      "id, title, description, status, problem_id, created_by, created_at, closed_at, closed_by, close_summary, close_durability, tags, coach_enabled, locked, participant_count, message_count, last_message_at"
    )
    .eq("id", id)
    .maybeSingle();
  // Classify: a transient read error must not look like a deleted topic (error-as-no-data, INV22 / §3.4). `null`
  // is reserved for a genuine not-found; an error throws so the page shows an honest error, not "not found".
  if (error) throw new Error(`Failed to load the topic: ${error.message}`);
  if (!data) return null;
  return {
    id: data.id,
    title: data.title,
    description: data.description,
    status: data.status,
    problemId: data.problem_id,
    createdBy: data.created_by,
    createdAt: data.created_at,
    closedAt: data.closed_at,
    closedBy: data.closed_by,
    closeSummary: data.close_summary,
    closeDurability: data.close_durability,
    tags: data.tags ?? [],
    participantCount: Number(data.participant_count ?? 0),
    messageCount: Number(data.message_count ?? 0),
    lastMessageAt: data.last_message_at ?? null,
    coachEnabled: data.coach_enabled ?? false,
    locked: data.locked ?? false,
  };
}

/**
 * Batch-resolve a set of auth user IDs to display names from `profiles`.
 *
 * Why a separate query instead of an embedded select: chat_messages.author_id
 * references auth.users(id), not profiles(id) — even though they share the
 * same UUIDs, PostgREST won't auto-detect the relationship. Doing a single
 * follow-up query on profiles is simpler than declaring a manual relationship
 * hint and survives schema evolution.
 *
 * Falls back to "Unknown" for any id we can't resolve (deleted profile,
 * system-emitted row, etc.) — never leaks the raw UUID into the UI.
 */
type ProfileLite = {
  name: string;
  avatarColor: string | null;
  avatarInitials: string | null;
};

async function resolveAuthorNames(
  supabase: ReturnType<typeof createClient>,
  authorIds: Array<string | null>
): Promise<Map<string, ProfileLite>> {
  const ids = Array.from(
    new Set(authorIds.filter((x): x is string => typeof x === "string"))
  );
  if (ids.length === 0) return new Map();
  // 100 ids a request (2026-12-16): a topic of 400+ people put every author in one `.in()`, past the gateway URL
  // limit, and every name fell back to blank.
  const { data, error } = await fetchAllPagedInResult<{ id: string; full_name: string | null; avatar_color: string | null; avatar_initials: string | null }>(
    ids,
    (k, f, t) => supabase.from("profiles").select("id, full_name, avatar_color, avatar_initials").in("id", k).order("id").range(f, t),
    { label: "chat author names" },
  );
  // Enrichment read (author display names): a hard throw here would nuke the whole message list on a name-lookup
  // blip, so LOG the error (non-silent) and fall back to blank names — the messages themselves still render.
  if (error) {
    // eslint-disable-next-line no-console
    console.error(`[chats.resolveAuthorNames] failed to resolve author names: ${error.message}`);
  }
  return new Map(
    (data ?? []).map((p) => [
      p.id as string,
      {
        name: (p.full_name as string) ?? "",
        avatarColor: (p.avatar_color as string | null) ?? null,
        avatarInitials: (p.avatar_initials as string | null) ?? null,
      },
    ])
  );
}

type ChatMessageRow = {
  id: string;
  topic_id: string;
  author_id: string | null;
  kind: string;
  body: string | null;
  media_url: string | null;
  media_type: string | null;
  reply_to_id: string | null;
  created_at: string;
  edited_at: string | null;
};

export async function fetchMessages(topicId: string): Promise<ChatMessage[]> {
  if (!supabaseEnabled) {
    return readDemoState().messages[topicId] ?? [];
  }
  const supabase = createClient();
  // Fetch messages + pins in parallel — they don't depend on each other.
  // Messages are PAGED (fetchAllPaged): a raw .select() is silently capped at 1000 rows by PostgREST, and with
  // the ascending order that dropped the NEWEST messages of a >1000-message channel — the active channel looked
  // frozen in the past (audit 2026-08-14). Paging past the cap preserves the "load the whole thread" behavior
  // without the truncation. The secondary `.order("id")` makes the order deterministic so range paging can't
  // skip/duplicate a row when two messages share a created_at at a page boundary. fetchAllPaged THROWS on a read
  // error (its contract) — an empty thread on a transient error is error-as-no-data (INV22 / §3.4), which would
  // look like a wiped conversation, so the throw surfaces an honest error instead.
  const [data, pinRes, marksRes] = await Promise.all([
    fetchAllPaged<ChatMessageRow>(
      (from, to) =>
        supabase
          .from("chat_messages")
          .select("id, topic_id, author_id, kind, body, media_url, media_type, reply_to_id, created_at, edited_at")
          .eq("topic_id", topicId)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      { label: "chat topic messages" }
    ),
    // Pins join — without this, every reload shows messages as
    // unpinned even when the row exists in chat_pins. §1.7 audit
    // caught this when the optimistic pin UI exposed the bug.
    supabase.from("chat_pins").select("message_id").eq("topic_id", topicId),
    // The coach's-help mark, ONLY for messages this viewer may see it on (0454): the author and leaders, never a peer.
    // Read through the database's verdict, not the column, so a peer's browser never receives it (§2.2).
    supabase.rpc("chat_ai_marks", { p_topic_id: topicId }),
  ]);
  if (data.length === 0) return [];
  // A failed read hides the marks (fail closed: showing one to the wrong person can't be undone) and never blanks the
  // thread — the mark is a footnote, the conversation is the point.
  if (marksRes.error) console.error("chat_ai_marks failed; marks hidden", marksRes.error.message);
  // A set of uuids comes back as bare strings or as { chat_ai_marks: id } rows depending on PostgREST's version; read
  // both, and never String() an object (that would be "[object Object]" and hide every mark).
  const markedIds = new Set(
    (marksRes.error ? [] : ((marksRes.data ?? []) as unknown[]))
      .map((x) => (typeof x === "string" ? x : (x as { chat_ai_marks?: unknown } | null)?.chat_ai_marks))
      .filter((x): x is string => typeof x === "string"),
  );

  const nameById = await resolveAuthorNames(
    supabase,
    data.map((m) => m.author_id as string | null)
  );
  // Same rule as the marks: a pin is a footnote, so a failed read shows the thread unpinned, but logged, never silent.
  if (pinRes.error) console.error("chat_pins read failed; pins hidden", pinRes.error.message);
  const pinnedIds = new Set(
    (pinRes.data ?? []).map((p) => p.message_id as string)
  );

  return data.map((m) => {
    const isSummary = m.kind === "summary";
    const profile = m.author_id ? nameById.get(m.author_id) : undefined;
    return {
      id: m.id,
      topicId: m.topic_id,
      authorId: m.author_id,
      authorName: isSummary
        ? "System summary"
        : profile?.name || "Unknown",
      authorAvatarColor: profile?.avatarColor ?? null,
      authorAvatarInitials: profile?.avatarInitials ?? null,
      kind: m.kind as ChatMessage["kind"],
      body: m.body,
      mediaUrl: m.media_url,
      mediaType: m.media_type,
      replyToId: m.reply_to_id,
      aiAssisted: markedIds.has(m.id),
      createdAt: m.created_at,
      editedAt: (m.edited_at as string | null) ?? null,
      pinned: pinnedIds.has(m.id),
    };
  });
}

export async function fetchParticipants(
  topicId: string
): Promise<ChatParticipant[]> {
  if (!supabaseEnabled) {
    return readDemoState().participants[topicId] ?? [];
  }
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_participants")
    .select("user_id, role, joined_at, left_at, message_count, last_seen_at")
    .eq("topic_id", topicId);
  // Throw on a transient read error — an empty participant list on error is error-as-no-data (INV22 / §3.4).
  if (error) throw new Error(`Failed to load the participants: ${error.message}`);
  if (!data) return [];

  const nameById = await resolveAuthorNames(
    supabase,
    data.map((p) => p.user_id as string)
  );

  return data.map((p) => ({
    userId: p.user_id,
    name: nameById.get(p.user_id)?.name || "Unknown",
    role: p.role,
    joinedAt: p.joined_at,
    leftAt: p.left_at,
    messageCount: p.message_count,
    lastSeenAt: p.last_seen_at,
  }));
}

/**
 * Add existing company members to a chat topic.
 *
 * Used by the in-chat "Invite" affordance — different semantic action
 * from the team-invitation flow. Team invitations onboard NEW people
 * to the company via email + invite link. This adds people who already
 * have accounts to the topic's participant roster, granting them read
 * + write per the §3.1 RLS rules (`chat_messages` is gated to active
 * participants of the topic).
 *
 * Upsert handles re-join: if a user was a participant previously but
 * marked `left_at`, this clears `left_at` and refreshes `joined_at` so
 * they don't appear as having left the conversation when re-added.
 */
export async function addParticipantsToTopic(
  topicId: string,
  userIds: string[]
): Promise<{ added: number }> {
  if (userIds.length === 0) return { added: 0 };
  if (!supabaseEnabled) return { added: userIds.length };
  const supabase = createClient();
  const rows = userIds.map((user_id) => ({
    topic_id: topicId,
    user_id,
    role: "member" as const,
    joined_at: new Date().toISOString(),
    left_at: null as string | null,
  }));
  const { error } = await supabase
    .from("chat_participants")
    .upsert(rows, { onConflict: "topic_id,user_id" });
  if (error) throw new Error(error.message);
  return { added: userIds.length };
}

// ─── Demo-mode writes ───────────────────────────────────────

export function demoPostMessage(args: {
  topicId: string;
  body: string;
  aiAssisted?: boolean;
  /** Optional message kind. Defaults to "message". Use "summary" for
   *  AI-generated thread summaries (§3.3 framed as the System's read). */
  kind?: ChatMessage["kind"];
  /** Override the author display for non-human posts (e.g. summary). */
  authorName?: string;
  /** Threaded reply to an existing message in this topic. */
  replyToId?: string | null;
}): ChatMessage {
  const state = readDemoState();
  const now = new Date().toISOString();
  const isSummary = args.kind === "summary";
  const msg: ChatMessage = {
    id: `m-${now}-${Math.floor(performance.now())}`,
    topicId: args.topicId,
    authorId: isSummary ? null : DEMO_USER_ID,
    authorName: args.authorName ?? (isSummary ? "System summary" : DEMO_USER_NAME),
    authorAvatarColor: null,
    authorAvatarInitials: null,
    kind: args.kind ?? "message",
    body: args.body,
    mediaUrl: null,
    mediaType: null,
    replyToId: args.replyToId ?? null,
    aiAssisted: args.aiAssisted ?? isSummary,
    createdAt: now,
    pinned: false,
  };
  const list = state.messages[args.topicId] ?? [];
  list.push(msg);
  state.messages[args.topicId] = list;

  // Touch topic counters + participant stats
  const topic = state.topics.find((t) => t.id === args.topicId);
  if (topic) {
    topic.messageCount += 1;
    topic.lastMessageAt = now;
  }
  const pList = state.participants[args.topicId] ?? [];
  const me = pList.find((p) => p.userId === DEMO_USER_ID);
  if (me) {
    me.messageCount += 1;
    me.lastSeenAt = now;
  }
  writeDemoState(state);
  return msg;
}

export function demoCreateTopic(args: {
  title: string;
  description: string;
  tags: string[];
}): ChatTopic {
  const state = readDemoState();
  const now = new Date().toISOString();
  const topic: ChatTopic = {
    id: `topic-${now}`,
    title: args.title,
    description: args.description,
    status: "open",
    problemId: null,
    createdBy: DEMO_USER_ID,
    createdAt: now,
    closedAt: null,
    closedBy: null,
    closeSummary: null,
    closeDurability: null,
    tags: args.tags,
    participantCount: 1,
    messageCount: 0,
    lastMessageAt: null,
      coachEnabled: false,
      locked: false,
  };
  state.topics.unshift(topic);
  state.messages[topic.id] = [];
  state.participants[topic.id] = [
    {
      userId: DEMO_USER_ID,
      name: DEMO_USER_NAME,
      role: "admin",
      joinedAt: now,
      leftAt: null,
      messageCount: 0,
      lastSeenAt: now,
    },
  ];
  writeDemoState(state);
  return topic;
}

export function demoTogglePin(args: {
  topicId: string;
  messageId: string;
}): boolean {
  const state = readDemoState();
  const list = state.messages[args.topicId] ?? [];
  const msg = list.find((m) => m.id === args.messageId);
  if (!msg) return false;
  msg.pinned = !msg.pinned;
  writeDemoState(state);
  return msg.pinned;
}

// ─── Unified writes (live + demo) ──────────────────────────────
//
// These wrappers replace direct calls to the demo* functions in pages.
// In live mode they hit Supabase respecting RLS; in demo mode they
// delegate to the localStorage demo* helpers.
//
// Why unified, not per-mode at the call site: the moment a page does
// `if (supabaseEnabled) liveCreate() else demoCreate()` you have to
// remember to keep both branches in sync. Centralizing the switch
// here means callers say `createTopic(...)` and never branch.

// `getMyCompanyId` was removed in favour of the session-scoped
// `loadUserContext()` cache. See src/lib/data/userContext.ts for the
// rationale (§1.7 R1 audit finding — cut 2 round trips per chat write).

export async function createTopic(args: {
  title: string;
  description: string;
  tags: string[];
  scope?: ChatScope;
}): Promise<ChatTopic> {
  if (!supabaseEnabled) {
    return demoCreateTopic(args);
  }
  const ctx = await loadUserContext();
  const supabase = createClient();

  const SEL =
    "id, title, description, status, problem_id, created_by, created_at, closed_at, closed_by, close_summary, close_durability, tags, coach_enabled";
  const base = {
    company_id: ctx.companyId,
    title: args.title,
    description: args.description || null,
    tags: args.tags,
    created_by: ctx.userId,
  };
  // Insert the topic with its surface scope (migration 0076). RLS validates
  // company_id == auth_company_id().
  let ins = await supabase
    .from("chat_topics")
    .insert({ ...base, scope: args.scope ?? "elostate" })
    .select(SEL)
    .single();
  // SELF-HEAL (2026-07-03): pre-0076 DBs have no `scope` column, so the insert
  // returns 42703 (undefined_column) — new topics can't be created ("not
  // saving"). Retry WITHOUT scope: pre-migration, 'elostate' is the only
  // surface that exists, so a scope-less insert IS an Elostate topic — no
  // mis-scoping (§1.5/§2). Only on 42703; a real error still throws below.
  if (ins.error && (ins.error as { code?: string }).code === "42703") {
    ins = await supabase.from("chat_topics").insert(base).select(SEL).single();
  }
  const { data: topicRow, error: topicErr } = ins;
  if (topicErr || !topicRow) {
    throw new Error(topicErr?.message ?? "Topic create failed.");
  }

  // Add creator as admin participant. Without this row, RLS forbids
  // the creator from posting messages (insert policy requires being a
  // current participant). We intentionally do this AFTER the topic row
  // so a permission failure here leaves a topic the user can still
  // see in the list but not post to — surfaceable, not silent.
  const { error: pErr } = await supabase.from("chat_participants").insert({
    topic_id: topicRow.id,
    user_id: ctx.userId,
    role: "admin",
  });
  if (pErr) {
    // Topic exists but participation didn't take. Surface honestly.
    throw new Error(
      `Topic created but admin participation failed: ${pErr.message}. Re-open the topic from the list once the issue is resolved.`
    );
  }

  return {
    id: topicRow.id,
    title: topicRow.title,
    description: topicRow.description,
    status: topicRow.status,
    problemId: topicRow.problem_id,
    createdBy: topicRow.created_by,
    createdAt: topicRow.created_at,
    closedAt: topicRow.closed_at,
    closedBy: topicRow.closed_by,
    closeSummary: topicRow.close_summary,
    closeDurability: topicRow.close_durability,
    tags: topicRow.tags ?? [],
    participantCount: 1,
    messageCount: 0,
    lastMessageAt: null,
      coachEnabled: false,
      locked: false,
  };
}

/** Team Chat message-edit window (queue #8). The 30-minute boundary
 *  is ALSO enforced at the database (RLS policy in migration 0068);
 *  this constant is the client-side mirror that shows/hides the edit
 *  affordance so the user never sees an option the server will deny. */
export const MESSAGE_EDIT_WINDOW_MS = 30 * 60 * 1000;

/** True if `createdAt` is within the edit window from now. */
export function isWithinEditWindow(createdAt: string): boolean {
  const t = new Date(createdAt).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t <= MESSAGE_EDIT_WINDOW_MS;
}

/**
 * Edit a Team Chat message (queue #8). Sender-only, within 30 minutes,
 * body only. The actual authorization is enforced at the database:
 *   • RLS ("chat_messages - update own recent") — sender + <30min +
 *     kind='message'.
 *   • the guard trigger — only the body may change; original_body is
 *     preserved on first edit; edited_at is stamped server-side.
 * A denied edit silently affects ZERO rows (RLS filter, no error), so
 * we verify the returned row — the same rows-affected discipline as
 * the file delete/classify fixes (audit H2). The prior body is
 * recorded in an append-only chat.message.edited event so §3.1's
 * "full history intact" survives the row becoming mutable.
 *
 * Returns the new body + edited_at for the caller to merge into its
 * existing message object (the caller already holds author/avatar).
 */
export async function editMessage(args: {
  messageId: string;
  body: string;
}): Promise<
  { ok: true; body: string; editedAt: string | null } | { ok: false; error: string }
> {
  if (!supabaseEnabled) {
    return { ok: false, error: "Editing is unavailable in demo mode." };
  }
  const trimmed = args.body.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "A message can't be empty." };
  }
  const supabase = createClient();

  // Existence pre-check, so a missing message gives a clearer error
  // than the generic not-allowed message below.
  const { data: before, error: beforeErr } = await supabase
    .from("chat_messages")
    .select("id")
    .eq("id", args.messageId)
    .maybeSingle();
  // A failed read is not a missing message (review 2026-12-14).
  if (beforeErr) {
    console.error(`[chats] message pre-check failed id=${args.messageId}: ${beforeErr.message}`);
    return { ok: false, error: "Couldn't check that message right now. Try again." };
  }
  if (!before) {
    return { ok: false, error: "Message not found." };
  }

  // The body update is gated by RLS (sender + <30min + kind='message')
  // and the guard trigger. The append-only chat.message.edited history
  // event is now emitted by the AFTER-UPDATE trigger
  // (chat_messages_emit_edit_event, migration 0069) IN THE SAME
  // TRANSACTION — atomic with the mutation it records (audit F1 / §3.1).
  // We no longer emit it app-side, so it cannot be lost while the body
  // change commits.
  const { data: after, error } = await supabase
    .from("chat_messages")
    .update({ body: trimmed })
    .eq("id", args.messageId)
    .select("id, edited_at, body")
    .maybeSingle();
  if (error) {
    return { ok: false, error: error.message };
  }
  if (!after) {
    return {
      ok: false,
      error:
        "You can only edit your own message, within 30 minutes of sending it.",
    };
  }

  return {
    ok: true,
    body: (after.body as string | null) ?? trimmed,
    editedAt: (after.edited_at as string | null) ?? null,
  };
}

export async function postMessage(args: {
  topicId: string;
  body: string;
  aiAssisted?: boolean;
  kind?: ChatMessage["kind"];
  authorName?: string;
  /** Threaded reply to an existing message in the same topic. The id
   *  must reference a message that already exists; RLS verifies the
   *  message is in the same company. */
  replyToId?: string | null;
  /** Asset System v1 — when kind='attachment', media_url holds
   *  `assets-v1://{fileId}` so the render path can resolve the
   *  file row + a signed URL. media_type carries the MIME. */
  mediaUrl?: string | null;
  mediaType?: string | null;
}): Promise<ChatMessage> {
  if (!supabaseEnabled) {
    return demoPostMessage(args);
  }
  const ctx = await loadUserContext();
  const supabase = createClient();

  // We use ctx.companyId rather than re-fetching from chat_topics. The user
  // can only post into topics that share their auth_company_id() (enforced
  // by RLS), so the two are guaranteed equal in any path that reaches here.
  // Skipping the topic lookup eliminates one round trip per post.
  const sentAiAssisted = args.aiAssisted ?? args.kind === "summary";
  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      topic_id: args.topicId,
      company_id: ctx.companyId,
      author_id: ctx.userId,
      kind: args.kind ?? "message",
      body: args.body,
      ai_assisted: sentAiAssisted,
      reply_to_id: args.replyToId ?? null,
      media_url: args.mediaUrl ?? null,
      media_type: args.mediaType ?? null,
    })
    // Not ai_assisted: the poster is the author, who sees their own mark, so it is what they just sent (below). Reading
    // it back would keep this path working only while signed-in readers can select the column (0454 phase B revokes it).
    .select("id, topic_id, author_id, kind, body, media_url, media_type, reply_to_id, created_at")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Post failed.");

  // Coach v2 (mirror frame, asset A11) — log per-heuristic pattern
  // observations on the FINAL posted text. The mirror chip in the
  // composer reads these durable counts back to decide whether to
  // surface itself on the next draft. Async fire-and-forget; if it
  // fails the post still stands.
  if (args.kind !== "summary" && args.body) {
    void import("@/lib/coach/observe").then(({ observePatterns }) =>
      observePatterns({
        subject: `chat_topic:${args.topicId}`,
        bodyText: args.body,
      })
    );
  }

  // Asset System v1 — emit asset.file.cited for every @file mention
  // in the body. Per §3.1 this is the citation event the §4 readout
  // measures. Direct insert via the user-side supabase client (events
  // RLS allows insert where company_id = auth_company_id()). Fire-
  // and-forget; if the emitter fails the post still stands.
  //
  // Per 2026-06-19 audit Finding #4: before emitting, verify the
  // citing user actually has SELECT access to the file (RLS-aware
  // check via the user-scoped client). Without this, a user who
  // pasted a marker for a file they cannot see could pollute the
  // citation rate metric. The data-integrity defense lives here.
  //
  // NOTE: dynamic import of @/lib/data/assetEvents would pull
  // "server-only" into this client-side data module. Instead we use
  // the existing user-scoped supabase client directly.
  if (args.body) {
    void (async () => {
      try {
        const { extractFileMentions } = await import("@/lib/files/fileMention");
        const mentions = extractFileMentions(args.body);
        if (mentions.length > 0) {
          // Batch the visibility + not-deprecated check into ONE query (was an
          // N+1: a SELECT per mention). RLS still scopes this .in(), so a file
          // the user can't SELECT is excluded. extractFileMentions already
          // returns UNIQUE fileIds, so this emits one citation event per unique
          // visible file. Same file-cite pattern as topic-decisions + resolutions.
          const ids = [...new Set(mentions.map((m) => m.fileId))];
          const { data: visibleFiles, error: filesErr } = await supabase
            .from("files")
            .select("id")
            .in("id", ids)
            .is("deprecated_at", null);
          // The file cites are dropped on a failed read (the message itself is saved), but logged (review 2026-12-14).
          if (filesErr) console.error(`[chats] file mention read failed; cites not saved: ${filesErr.message}`);
          const visible = new Set((visibleFiles ?? []).map((f) => f.id as string));
          const rows = mentions
            .filter((m) => visible.has(m.fileId))
            .map((m) => ({
              company_id: ctx.companyId,
              actor: ctx.userId,
              kind: "asset.file.cited",
              subject: `file:${m.fileId}`,
              payload: {
                file_id: m.fileId,
                cited_in: `chat_topic:${args.topicId}`,
                cited_in_message: data.id,
              },
            }));
          if (rows.length > 0) {
            // A refused insert returns an error, it doesn't throw; log it so a lost citation is seen (audit 2026-12-15).
            const { error: citeErr } = await supabase.from("events").insert(rows);
            if (citeErr) console.error(`[chats] file citation events not saved: ${citeErr.message}`);
          }
        }
      } catch {
        /* observation failure is non-fatal */
      }
    })();
  }

  // Resolve poster's display name. Override beats summary-system-author
  // beats cached profile name beats email. The cached full_name in ctx
  // saves the profile lookup that used to run per-post.
  let resolvedName: string;
  if (args.authorName) {
    resolvedName = args.authorName;
  } else if (args.kind === "summary") {
    resolvedName = "System summary";
  } else {
    resolvedName = ctx.fullName || ctx.email || "You";
  }

  return {
    id: data.id,
    topicId: data.topic_id,
    authorId: data.author_id,
    authorName: resolvedName,
    // Optimistic post — the userContext cache doesn't carry avatar
    // fields yet, so the row renders with defaults until the next
    // fetchMessages pulls the canonical values. The optimistic row
    // is replaced by the server-confirmed row on the next refresh.
    authorAvatarColor: null,
    authorAvatarInitials: null,
    kind: data.kind,
    body: data.body,
    mediaUrl: data.media_url,
    mediaType: data.media_type,
    replyToId: data.reply_to_id,
    aiAssisted: sentAiAssisted,
    createdAt: data.created_at,
    pinned: false,
  };
}

export async function togglePin(args: {
  topicId: string;
  messageId: string;
}): Promise<boolean> {
  if (!supabaseEnabled) {
    return demoTogglePin(args);
  }
  const supabase = createClient();
  // Probe whether a pin row already exists; toggle accordingly.
  const { data: existing, error: probeErr } = await supabase
    .from("chat_pins")
    .select("message_id")
    .eq("message_id", args.messageId)
    .maybeSingle();
  // A failed probe is not "not pinned": guessing would turn an unpin into a second pin.
  if (probeErr) throw new Error(probeErr.message);
  if (existing) {
    const { error } = await supabase
      .from("chat_pins")
      .delete()
      .eq("message_id", args.messageId);
    if (error) throw new Error(error.message);
    return false;
  }
  const ctx = await loadUserContext();
  // company_id is NOT NULL on chat_pins and not auto-populated by the
  // schema. We use ctx.companyId (guaranteed equal to the topic's
  // company_id by RLS) instead of re-fetching from chat_topics. The
  // §1.7 audit caught the original missing-company_id bug; this refactor
  // also eliminates the redundant topic lookup.
  const { error } = await supabase.from("chat_pins").insert({
    topic_id: args.topicId,
    message_id: args.messageId,
    company_id: ctx.companyId,
    pinned_by: ctx.userId,
  });
  if (error) throw new Error(error.message);
  return true;
}

/**
 * §3.5 durability review — record the consequence of a closed topic.
 *
 * Setting close_durability for the first time (or changing it later)
 * fires `chat.topic_durability_reviewed` via the 0015 trigger, which
 * derives the appropriate consequence signal (resolution_held,
 * problem_recurrence, partial_resolution). "unknown" earns no signal
 * by design — it means "we haven't measured the consequence yet."
 *
 * No demo branch: durability review is a §3.5 measurement and only
 * makes sense against persisted topics. In demo mode the closed topic
 * lives in localStorage and we just update the local state.
 */
export type DurabilityReview = "held" | "reopened" | "partial" | "unknown";

export async function reviewDurability(args: {
  topicId: string;
  durability: DurabilityReview;
}): Promise<boolean> {
  if (!supabaseEnabled) {
    const state = readDemoState();
    const topic = state.topics.find((t) => t.id === args.topicId);
    if (!topic) return false;
    topic.closeDurability = args.durability;
    writeDemoState(state);
    return true;
  }
  const supabase = createClient();
  // RLS (topic admins only) filters a refused update to 0 rows with NO error: count them, or a refusal read as saved
  // (review 2026-12-14).
  const { data: changed, error } = await supabase
    .from("chat_topics")
    .update({ close_durability: args.durability })
    .eq("id", args.topicId)
    .select("id");
  if (error) throw new Error(error.message);
  return (changed?.length ?? 0) > 0;
}

export async function closeTopic(args: {
  topicId: string;
  summary: string;
}): Promise<boolean> {
  if (!supabaseEnabled) {
    return demoCloseTopic(args);
  }
  const ctx = await loadUserContext();
  const supabase = createClient();
  // RLS (topic admins only) filters a refused update to 0 rows with NO error: count them, or a refusal read as saved
  // (review 2026-12-14).
  const { data: changed, error } = await supabase
    .from("chat_topics")
    .update({
      status: "closed",
      closed_at: new Date().toISOString(),
      closed_by: ctx.userId,
      close_summary: args.summary,
    })
    .eq("id", args.topicId)
    .select("id");
  if (error) throw new Error(error.message);
  return (changed?.length ?? 0) > 0;
}

export function demoCloseTopic(args: {
  topicId: string;
  summary: string;
}): boolean {
  const state = readDemoState();
  const topic = state.topics.find((t) => t.id === args.topicId);
  if (!topic) return false;
  topic.status = "closed";
  topic.closedAt = new Date().toISOString();
  topic.closedBy = DEMO_USER_ID;
  topic.closeSummary = args.summary;
  const list = state.messages[args.topicId] ?? [];
  list.push({
    id: `system-close-${Date.now()}`,
    topicId: args.topicId,
    authorId: DEMO_USER_ID,
    authorAvatarColor: null,
    authorAvatarInitials: null,
    authorName: DEMO_USER_NAME,
    kind: "system",
    body: `Topic closed: ${args.summary}`,
    mediaUrl: null,
    mediaType: null,
    replyToId: null,
    aiAssisted: false,
    createdAt: new Date().toISOString(),
    pinned: false,
  });
  state.messages[args.topicId] = list;
  writeDemoState(state);
  return true;
}
