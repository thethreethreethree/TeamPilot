import { toCsv } from "@/lib/export/toCsv";
import { withoutHiddenAnswers, type FieldValue, type FieldView } from "@/lib/coach/remote/revenue/aiFields";

/**
 * The company's deals, accounts and contacts in the company export (C-SEC-26, beside the calls): the records a company
 * keeps here, as spreadsheets it can take elsewhere. Read from the current-state views (the latest value of each field,
 * replayed from the append-only events, §3.1) — so an erased contact's personal fields are already gone (§3.1.1).
 *
 * The browser pulls each kind a page at a time (RECORDS_PAGE rows, keyed by id) and writes one CSV per kind. A row
 * added while the export runs may or may not be in it; one that existed when it began always is.
 */

export const RECORD_KINDS = ["deals", "accounts", "contacts", "deal_contacts"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const isRecordKind = (v: unknown): v is RecordKind => typeof v === "string" && (RECORD_KINDS as readonly string[]).includes(v);

/** Rows per page. A deal row is a few hundred bytes, so a page stays far under the 4.5 MB a response may carry. */
export const RECORDS_PAGE = 1000;

const U = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ONE = new RegExp(`^${U}$`, "i");
const PAIR = new RegExp(`^(${U})\\|(${U})$`, "i");
/**
 * The page marker: the last id read, or for deal_contacts the last "dealId|contactId" pair (the view is one row per
 * pair). Anything else is refused, since it goes into a query filter.
 */
export function parseRecordsAfter(kind: RecordKind, raw: string | null): { id: string } | { deal: string; contact: string } | null | "bad" {
  if (raw === null || raw === "") return null;
  if (kind === "deal_contacts") {
    const m = PAIR.exec(raw);
    return m?.[1] && m[2] ? { deal: m[1].toLowerCase(), contact: m[2].toLowerCase() } : "bad";
  }
  return ONE.test(raw) ? { id: raw.toLowerCase() } : "bad";
}

export type ExportedDeal = {
  id: string;
  name: string | null;
  organization: string | null;
  rep: string | null;
  accountId: string | null;
  status: string;
  stage: string | null;
  amount: number | null;
  closeDate: string | null;
  nextCallDate: string | null;
  source: string | null;
  callCount: number;
  lastCallAt: string | null;
  createdAt: string;
  /** The company's own AI fields (0470), by field id: a person's value, else the AI's answer. Absent = no value. */
  fields?: Record<string, string>;
};
/** A company field as a deals.csv column. */
export type ExportField = { id: string; name: string };
export type ExportedAccount = { id: string; name: string | null; createdAt: string };
export type ExportedContact = { id: string; name: string | null; title: string | null; email: string | null; phone: string | null; accountId: string | null; createdAt: string };
export type ExportedDealContact = { dealId: string; contactId: string; role: string | null; addedAt: string };

export type RecordRow = ExportedDeal | ExportedAccount | ExportedContact | ExportedDealContact;
export type RecordSet = { deals: ExportedDeal[]; accounts: ExportedAccount[]; contacts: ExportedContact[]; deal_contacts: ExportedDealContact[] };

const s = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** A field value as a spreadsheet cell: plain, never locale-formatted (valueWord formats numbers for the screen). */
export function fieldCell(v: FieldValue): string {
  if ("text" in v) return v.text;
  if ("yes" in v) return v.yes ? "Yes" : "No";
  if ("number" in v) return String(v.number);
  if ("date" in v) return v.date;
  return v.choice;
}

/**
 * A deal's AI field cells for the export: the person's value if there is one, otherwise the AI's answer, with any AI
 * answer citing a call hidden from the exporter dropped first (withoutHiddenAnswers — the board's rule). Pure.
 */
export function dealFieldCells(views: FieldView[], hidden: Set<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of withoutHiddenAnswers(views, hidden)) {
    const shown = v.value ?? v.ai?.value ?? null;
    if (shown) out[v.fieldId] = fieldCell(shown);
  }
  return out;
}

/** The column name of a company field: its own name, kept apart from the fixed columns and from each other. */
function fieldColumns(fields: ExportField[], taken: string[]): Array<{ id: string; col: string }> {
  const used = new Set(taken);
  return fields.map((f) => {
    let col = `field: ${f.name}`;
    for (let i = 2; used.has(col); i++) col = `field: ${f.name} (${i})`;
    used.add(col);
    return { id: f.id, col };
  });
}

const DEAL_COLUMNS = ["deal_id", "name", "organization", "rep", "account_id", "status", "stage", "amount", "close_date", "next_call_date", "source", "calls", "last_call_at", "created_at"];

/** deals.csv, with one column per company field after the fixed ones. Cells are formula-guarded by toCsv. Pure. */
export function dealsCsv(rows: ExportedDeal[], fields: ExportField[] = []): string {
  const extra = fieldColumns(fields, DEAL_COLUMNS);
  return toCsv(
    rows.map((d) => ({
      deal_id: d.id,
      name: s(d.name),
      organization: s(d.organization),
      rep: s(d.rep),
      account_id: s(d.accountId),
      status: d.status,
      stage: s(d.stage),
      amount: s(d.amount),
      close_date: s(d.closeDate),
      next_call_date: s(d.nextCallDate),
      source: s(d.source),
      calls: String(d.callCount),
      last_call_at: s(d.lastCallAt),
      created_at: d.createdAt,
      ...Object.fromEntries(extra.map((x) => [x.col, d.fields?.[x.id] ?? ""])),
    })),
    [...DEAL_COLUMNS, ...extra.map((x) => x.col)],
  );
}

export function accountsCsv(rows: ExportedAccount[]): string {
  return toCsv(rows.map((a) => ({ account_id: a.id, name: s(a.name), created_at: a.createdAt })), ["account_id", "name", "created_at"]);
}

export function contactsCsv(rows: ExportedContact[]): string {
  return toCsv(
    rows.map((c) => ({ contact_id: c.id, name: s(c.name), title: s(c.title), email: s(c.email), phone: s(c.phone), account_id: s(c.accountId), created_at: c.createdAt })),
    ["contact_id", "name", "title", "email", "phone", "account_id", "created_at"],
  );
}

export function dealContactsCsv(rows: ExportedDealContact[]): string {
  return toCsv(rows.map((r) => ({ deal_id: r.dealId, contact_id: r.contactId, role: s(r.role), added_at: r.addedAt })), ["deal_id", "contact_id", "role", "added_at"]);
}

/** The README lines for the records, in counts. Pure. */
export function recordsReadmeLines(r: RecordSet): string[] {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return [
    `deals.csv        ${n(r.deals.length, "deal", "deals")}: stage, status, amount, dates, rep and account id, then a column per company field (a person's value, otherwise the AI's answer; an AI answer from a call hidden from you is left out).`,
    `accounts.csv     ${n(r.accounts.length, "account", "accounts")}.`,
    `contacts.csv     ${n(r.contacts.length, "contact", "contacts")}: title, email, phone and account id.`,
    `deal_contacts.csv ${n(r.deal_contacts.length, "link", "links")} between a deal and a person on it, with their role.`,
  ];
}
