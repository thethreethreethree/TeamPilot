/**
 * A deal's field history (revenue plan phase 8; Gong F23.11): every recorded change to the deal — stage, amount, close
 * date, next call, source, account, name, organization — with what it was before, who changed it and when. Read from the
 * deal's own append-only event log (remote_prospect_events, newest first), so nothing new is stored. "From" is the same
 * field's previous event in the window read; the first one shown has none. Pure.
 */
import { CATEGORY_WORD, REASON_WORD, categoryValue } from "./dealCategory";
import { DEAL_TYPE_WORD, dealTypeOf } from "./dealType";
import { CONTRACT_WORD, contractOf } from "./dealContract";
export type HistoryEvent = { kind: string; value: Record<string, unknown> | null; actor_id: string | null; created_at: string };
export type FieldChange = { at: string; who: string; field: string; from: string | null; to: string };
export type Fmt = { money: (n: number) => string; date: (iso: string) => string; account?: (id: string) => string | undefined };

const FIELD: Record<string, string> = {
  stage: "Stage", amount: "Amount", close_date: "Close date", next_call: "Next call", source: "Source", account: "Account", name: "Name", organization: "Organization",
  forecast_category: "Forecast category", region: "Region", product_line: "Product line", deal_type: "Deal type", contract: "Contract",
};
/** The event kinds a field change is read from (fieldChanges); a reader that wants only changes asks for these. */
export const FIELD_KINDS = Object.keys(FIELD);

export function valueWord(kind: string, v: Record<string, unknown> | null, fmt: Fmt): string {
  const x = v ?? {};
  if (kind === "stage") {
    const status = x.status === "won" ? "Won" : x.status === "lost" ? "Lost" : "Open";
    return typeof x.label === "string" && x.label ? `${x.label} (${status.toLowerCase()})` : status;
  }
  if (kind === "amount") return typeof x.amount === "number" ? fmt.money(x.amount) : "none";
  // Revenue Phase 13b (0412): the category and why — the move's reason is part of what changed.
  if (kind === "forecast_category") {
    const c = categoryValue(x);
    return c ? `${CATEGORY_WORD[c.category]} (${REASON_WORD[c.reason]})` : "none";
  }
  if (kind === "deal_type") {
    const t = dealTypeOf(x);
    return t ? DEAL_TYPE_WORD[t] : "none";
  }
  // 0485 (C-DEAL-26): how far the contract got.
  if (kind === "contract") {
    const c = contractOf(x);
    return c ? CONTRACT_WORD[c] : "none";
  }
  if (kind === "close_date" || kind === "next_call") {
    if (typeof x.date !== "string") return "none";
    return `${fmt.date(x.date)}${typeof x.time === "string" ? ` ${x.time}` : ""}`;
  }
  // An account by its name where the reader can see it (review 2026-11-27: "linked" both times hid a move A → B).
  if (kind === "account") return typeof x.account_id === "string" && x.account_id ? fmt.account?.(x.account_id) ?? "an account" : "none";
  return typeof x.text === "string" && x.text ? x.text : "none";
}

export function fieldChanges(events: HistoryEvent[], names: Map<string, string>, fmt: Fmt): FieldChange[] {
  const out: FieldChange[] = [];
  events.forEach((e, i) => {
    const field = FIELD[e.kind];
    if (!field) return;
    const prev = events.slice(i + 1).find((o) => o.kind === e.kind);
    const to = valueWord(e.kind, e.value, fmt);
    const from = prev ? valueWord(prev.kind, prev.value, fmt) : null;
    // Saved again unchanged is not a change; an account is the same only when it's the same account (two unnamed
    // accounts both read "an account").
    const same = e.kind === "account" ? !!prev && (prev.value?.account_id ?? null) === (e.value?.account_id ?? null) : from === to;
    if (same) return;
    const who = (e.actor_id ? names.get(e.actor_id) : undefined) || "A teammate";
    out.push({ at: e.created_at, who, field, from, to });
  });
  return out;
}
