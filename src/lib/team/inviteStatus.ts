/**
 * The state of an invitation link, judged before anyone signs up (2026-12-10 audit). Mirrors accept_invitation()
 * (migration 0114) term for term, in its order: not found → already accepted → revoked → expired. The RPC stays the
 * authority at accept time; this only lets the invite page say so up front instead of after an account is created.
 */
export type InviteStatus = "valid" | "not_found" | "accepted" | "revoked" | "expired";

export type InviteRow = {
  email: string;
  accepted_at: string | null;
  revoked_at: string | null;
  expires_at: string;
};

export function inviteStatus(row: InviteRow | null, now: Date = new Date()): InviteStatus {
  if (!row) return "not_found";
  if (row.accepted_at) return "accepted";
  if (row.revoked_at) return "revoked";
  if (new Date(row.expires_at).getTime() < now.getTime()) return "expired";
  return "valid";
}

/** What the invite page shows for a link that can't be used. */
export const INVITE_STATUS_MESSAGE: Record<Exclude<InviteStatus, "valid">, string> = {
  not_found: "This invitation link isn't valid. Check you copied the whole link, or ask the person who invited you to send a new one.",
  accepted: "This invitation has already been used. If it was yours, sign in instead.",
  revoked: "This invitation was cancelled. Ask the person who invited you to send a new one.",
  expired: "This invitation has expired. Ask the person who invited you to send a new one.",
};
