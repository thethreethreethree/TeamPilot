import type { ProspectRow } from "../prospects";
import { stageId } from "./stageIds";

/**
 * A deal's contract (0485; Gong gap C-DEAL-26 "alert if a deal has progressed and no contract exists or has been
 * drafted"). EloState records THAT a contract exists and how far it got — drafted, sent, signed — on the deal's own
 * append-only log as { status } (null = cleared); the latest event decides. Never its text, terms or file.
 * A stage may carry needs_contract: from the first such stage in the company's order on, an open deal should have one.
 */
export const CONTRACT_STATUSES = ["drafted", "sent", "signed"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const CONTRACT_WORD: Record<ContractStatus, string> = { drafted: "Drafted", sent: "Sent", signed: "Signed" };
export const isContractStatus = (v: unknown): v is ContractStatus => typeof v === "string" && (CONTRACT_STATUSES as readonly string[]).includes(v);

/** The stored value for a set: a status or null (cleared). Anything else is refused (null). */
export function contractEvent(value: unknown): { status: ContractStatus | null } | null {
  if (value === null || value === "") return { status: null };
  return isContractStatus(value) ? { status: value } : null;
}

/** The status in a stored value; null when cleared or unreadable. */
export function contractOf(value: unknown): ContractStatus | null {
  const s = value && typeof value === "object" ? (value as { status?: unknown }).status : undefined;
  return isContractStatus(s) ? s : null;
}

/** Each deal's current contract from its 'contract' events — the latest one decides, a clear included. */
export function latestContracts(events: Array<{ id?: number; prospect_id: string; kind: string; value: unknown; created_at: string }>): Map<string, ContractStatus> {
  return new Map([...latestContractEntries(events)].map(([k, x]) => [k, x.status]));
}

/** C-DEAL-35: the same verdict with WHEN the latest status was set (a "sent" deal's silence is measured from it). */
export function latestContractEntries(events: Array<{ id?: number; prospect_id: string; kind: string; value: unknown; created_at: string }>): Map<string, { status: ContractStatus; at: string }> {
  const latest = new Map<string, { v: ContractStatus | null; at: string; id: number }>();
  for (const e of events) {
    if (e.kind !== "contract") continue;
    const id = typeof e.id === "number" ? e.id : -1;
    const had = latest.get(e.prospect_id);
    if (!had || e.created_at > had.at || (e.created_at === had.at && id >= had.id)) latest.set(e.prospect_id, { v: contractOf(e.value), at: e.created_at, id });
  }
  const out = new Map<string, { status: ContractStatus; at: string }>();
  for (const [k, x] of latest) if (x.v) out.set(k, { status: x.v, at: x.at });
  return out;
}

type ListStage = { name: string; id?: string; needs_contract?: boolean };

/**
 * THE RULE, one place (the bell and the deal panel both consume it): the deal is OPEN, has no contract, and its stage
 * (matched by name, case and edge spaces ignored, as the stage picker does) is at or after the first stage in the
 * company's order that needs one. Returns the id of the deal's stage, or null when nothing is missing. A deal whose
 * stage isn't on the list is not judged. Pure.
 */
export function contractMissingAt(deal: Pick<ProspectRow, "status" | "stageLabel"> & { contract?: ContractStatus | null }, stages: ListStage[] | null | undefined): string | null {
  if (!stages?.length || deal.status !== "open" || deal.contract) return null;
  const first = stages.findIndex((s) => s.needs_contract === true);
  if (first < 0) return null;
  const label = (deal.stageLabel ?? "").trim().toLowerCase();
  if (!label) return null;
  const at = stages.findIndex((s) => s.name.trim().toLowerCase() === label);
  return at >= first ? stageId(stages[at]!) : null;
}
