import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { askCoachTurn } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { historyBlock, type Turn } from "../askPipeline";
import { AccountReadError, listAccounts, type AccountRow } from "./accounts";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * Gong gap C-AI-34 (founder picker 2026-12-12, Ask and Assistant batch): the Assistant on the Account board. One
 * question over every account in view — the same facts the Accounts list shows (open deals and amount, won and lost,
 * last call, last reply, contacts, activity) and each account's open deals (stage, amount, close date) — answered with
 * [A#] references that open the account. Everything is read through the CALLER's client (listAccounts and its RLS), so
 * a rep asks about their accounts and a manager about their tree's. Follow-ups are kept by the page, never stored
 * (the pipeline Ask's rule, askPipeline.ts).
 */
export const ACCOUNTS_SYSTEM = `You are a sales coach. A rep, or their manager, is asking about their customer accounts.
Answer grounded ONLY in the numbered accounts below: their open deals and amounts, deals won and lost, last call, last
customer reply or meeting, number of contacts, activity level, and each open deal's stage, amount and close date. Cite
the accounts you rely on with their numbers in square brackets, e.g. "Acme has gone quiet [A3]". Cite only numbers that
appear below. Never invent an account, a figure or a conversation; these are facts, not call transcripts — if the data
cannot answer the question, say what is missing.

Be concrete and practical: name the accounts, the reason, and one next step for each that matters. A few short
paragraphs or a short list at most.`;

/** Accounts read per question — most recent contact first (listAccounts' order). The answer says when it was capped. */
export const ACCOUNTS_CAP = 60;
const DEALS_PER_ACCOUNT = 5;

export type AccountCitation = { ref: number; accountId: string; name: string };
type OpenDeal = { account_id: string; name: string | null; stage_label: string | null; amount: number | string | null; close_date: string | null };

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "none");

/** Pure: the numbered context the AI reads, and the ref → account map. */
export function buildAccountsContext(accounts: AccountRow[], deals: Map<string, OpenDeal[]>): { text: string; refs: Map<number, { accountId: string; name: string }> } {
  const refs = new Map<number, { accountId: string; name: string }>();
  const blocks = accounts.map((a, i) => {
    const n = i + 1;
    refs.set(n, { accountId: a.id, name: a.name });
    const lines = [
      `[A${n}] ${a.name} — open deals: ${a.openDeals}${a.openDeals ? ` ($${a.openAmount})` : ""} · won: ${a.wonDeals} · lost: ${a.lostDeals} · contacts: ${a.contacts}`,
      `   last call: ${day(a.lastCallAt)}${a.lastReplyAt ? ` · last customer reply or meeting (logged by another tool): ${day(a.lastReplyAt)}` : ""} · activity (90 days): ${a.activity.level}, ${a.activity.calls90} two-way call${a.activity.calls90 === 1 ? "" : "s"}`,
    ];
    // C-ACCT-10: the list's own disengaging verdict, consumed (never re-derived by the model).
    if (a.disengaging) lines.push(`   disengaging: ${a.disengaging.callsBefore} two-way calls in the 30 to 120 days before, none and no reply in the last ${a.disengaging.quietDays} days`);
    const open = deals.get(a.id) ?? [];
    for (const d of open.slice(0, DEALS_PER_ACCOUNT)) {
      const amt = d.amount === null || d.amount === "" ? null : Number(d.amount);
      lines.push(`   open deal: ${d.name ?? "Unnamed deal"}${d.stage_label ? `, stage "${d.stage_label}"` : ""}${amt !== null && Number.isFinite(amt) ? `, $${amt}` : ""}, close ${d.close_date ?? "not set"}`);
    }
    if (open.length > DEALS_PER_ACCOUNT) lines.push(`   (${open.length - DEALS_PER_ACCOUNT} more open deals not listed)`);
    return lines.join("\n");
  });
  return { text: blocks.join("\n"), refs };
}

/** Pure: [A#] citations that name a real account, deduplicated, in order of first use. */
export function resolveAccountCitations(answer: string, refs: Map<number, { accountId: string; name: string }>): AccountCitation[] {
  const out: AccountCitation[] = [];
  const seen = new Set<number>();
  for (const m of answer.matchAll(/\[A(\d+)\]/g)) {
    const n = Number(m[1]);
    const r = refs.get(n);
    if (!r || seen.has(n)) continue;
    seen.add(n);
    out.push({ ref: n, accountId: r.accountId, name: r.name });
  }
  return out;
}

export type AccountsAnswer =
  | { ok: true; suppressed: true }
  | { ok: true; suppressed: false; answer: string; citations: AccountCitation[]; accounts: number; capped: boolean }
  | { ok: false; status: 400 | 500 | 502; error: string };

/**
 * `only` (C-AI-35, Gong's portfolio questions with account/segment filters): the accounts the person's filters left on
 * screen. It only narrows what listAccounts read through their own client — an id they can't see isn't added.
 */
export async function askAccounts(args: { db: SupabaseClient; companyId: string; me: string; scope: "mine" | "team"; question: string; history?: Turn[]; only?: string[] }): Promise<AccountsAnswer> {
  const { db, question } = args;
  let all: AccountRow[];
  let listCapped: boolean;
  try {
    // Named ids (the filtered list on screen) are read by id, so a searched account past the list cap still counts.
    const r = await listAccounts(db, args.me, args.scope, undefined, args.only);
    all = r.accounts;
    listCapped = r.capped;
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    return { ok: false, status: 500, error: "Couldn't read the accounts — try again." };
  }
  if (all.length === 0) return { ok: false, status: 400, error: "There are no accounts here yet." };
  if (args.only) {
    const keep = new Set(args.only);
    all = all.filter((a) => keep.has(a.id));
    if (all.length === 0) return { ok: false, status: 400, error: "None of the filtered accounts can be read — clear the filters and try again." };
  }
  const accounts = all.slice(0, ACCOUNTS_CAP);
  // Their open deals, through the caller's client (a deal they can't see isn't listed). A failed read stops before the
  // paid AI call.
  // Every open deal of these accounts, paged (review 2026-12-20): one read stopped at 1,000, so an account with many
  // deals pushed another's out and the "more open deals not listed" line counted from the cut. Soonest close first.
  const { data, error } = await fetchAllPagedResult<OpenDeal>(
    (from, to) =>
      db
        .from("remote_prospects_current")
        .select("account_id, name, stage_label, amount, close_date, id")
        .in("account_id", accounts.map((a) => a.id))
        .eq("status", "open")
        .order("close_date", { ascending: true, nullsFirst: false })
        .order("id")
        .range(from, to),
    { label: "ask accounts deals", maxRows: 50_000 },
  );
  if (error) return { ok: false, status: 500, error: "Couldn't read the accounts' deals — try again." };
  const deals = new Map<string, OpenDeal[]>();
  for (const d of (data ?? []) as OpenDeal[]) deals.set(d.account_id, [...(deals.get(d.account_id) ?? []), d]);
  const { text, refs } = buildAccountsContext(accounts, deals);
  const capped = listCapped || all.length > accounts.length;
  const r = await askCoachTurn({
    companyId: args.companyId,
    systemPrompt: ACCOUNTS_SYSTEM + CONVERSATION_IS_DATA,
    userMessage: `Accounts (${accounts.length}${capped ? `, the ${accounts.length} with the most recent contact` : ""}):\n${text}\n\n${historyBlock(args.history ?? [])}Question: ${question}`,
    sessionId: null,
  });
  if (r.suppressed) return { ok: true, suppressed: true };
  const answer = r.text.trim();
  if (!answer) return { ok: false, status: 502, error: "The coach didn't answer. Try again." };
  return { ok: true, suppressed: false, answer, citations: resolveAccountCitations(answer, refs), accounts: accounts.length, capped };
}
