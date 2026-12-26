"use client";

import { useCallback, useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Loader2, UserPlus, X, KeyRound, Mail, User, Copy, Check } from "lucide-react";
import { siteUrl } from "@/lib/siteUrl";
import { useDialog } from "@/components/ui/useDialog";
import { namingSignedOut } from "@/lib/http/signedOut";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Streamlined "Add agent" (2026-08-21). Two paths, no manual invite link:
 *   - Existing: the email already has an Elostate / Sales Coach account. Someone already in this team is re-added
 *     immediately; anyone else gets an invitation link to accept while signed in as themselves (review 2026-12-14:
 *     a direct move let any admin take over a solo account).
 *   - New: brand-new person → created with a picked TEAM PASSWORD; they set their own password on first login.
 * Optionally grants a Sales Coach role at add time (so it's one step, not two). POSTs /api/team/add-member.
 */

type TeamPassword = { id: string; title: string; secret: string; created_at: string };
type CoachRole = "staff" | "admin" | null;

export function AddAgentDialog({
  open,
  onClose,
  onAdded,
  onMaybeAdded,
  product = "Sales Coach",
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (msg: string) => void;
  /** No answer: the team list behind the dialog is read again, so the line's "check the team list" has a list to check
   *  (supervisor round 28). The dialog stays open with what was typed. */
  onMaybeAdded?: () => void;
  /** The product the access is for, in the copy only (Remote Sales → People, 2026-12-24). The role is the same. */
  product?: string;
}) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [coachRole, setCoachRole] = useState<CoachRole>("staff");
  const [passwords, setPasswords] = useState<TeamPassword[] | null>(null);
  // A failed read is not "no team password yet" — that would send the admin to create a duplicate (2026-11-23).
  const [passwordsFailed, setPasswordsFailed] = useState(false);
  const [teamPasswordId, setTeamPasswordId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the person must accept an invitation (they belong to no team, or a team of one). The dialog stays open
  // on the link so the admin can send it; closing without it would leave them believing the rep was added.
  const [invite, setInvite] = useState<{ email: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Load team passwords (for the "new user" path picker). Try again on its failure line runs this alone, keeping what
  // the admin typed (2026-12-24 sweep: it said to close and open the dialog, which cleared the form).
  const loadPasswords = useCallback(async () => {
    const res = await fetch("/api/team/passwords").catch(() => null);
    // An unreadable body is a failed read too, so the line comes back instead of the retry throwing.
    const d = res && res.ok ? ((namingSignedOut(res.status, await res.json().catch(() => null))) as { passwords?: TeamPassword[] } | null) : null;
    if (d) {
      const list: TeamPassword[] = d.passwords ?? [];
      setPasswords(list);
      setTeamPasswordId(list[0]?.id ?? "");
      setPasswordsFailed(false);
    } else setPasswordsFailed(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    setEmail(""); setFullName(""); setError(null); setMode("existing"); setCoachRole("staff"); setPasswordsFailed(false);
    setInvite(null); setCopied(false);
    void loadPasswords();
  }, [open, loadPasswords]);

  const dialogRef = useDialog(onClose, open);
  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const addr = email.trim();
    if (!addr || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) { setError("Enter a valid email address."); return; }
    if (mode === "new" && !teamPasswordId) { setError("Create or pick a team password first."); return; }
    setBusy(true); setError(null);
    try {
      const payload = mode === "new"
        ? { mode: "new", email: addr, teamPasswordId, salesCoachRole: coachRole, fullName: fullName.trim() || undefined }
        : { mode: "existing", email: addr, salesCoachRole: coachRole };
      const res = await sendJson("/api/team/add-member", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      // No answer: the member may have been added. Adding again would read as "already on the team" or make a second
      // invitation, so the line says to check the team list first (2026-12-24 sweep).
      if (res.unknown) { setError("The server did not answer, so this member may have been added. Check the team list before adding them again."); onMaybeAdded?.(); return; }
      if (!res.ok) { const j = res.j as { error?: string }; setError(j.error ?? "Couldn't add that member."); return; }
      const d = res.j as { mode?: string; code?: unknown };
      if (d?.mode === "invited" && typeof d.code === "string") {
        setInvite({ email: addr, url: `${siteUrl()}/invite/${d.code}` });
        return;
      }
      onAdded(mode === "new"
        ? `${addr} was added. Share the team password with them — they'll set their own on first login.`
        : `${addr} was added to the team.`);
      onClose();
    } catch { setError("Couldn't reach the server."); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[80] flex items-center justify-center p-4 bg-black/60" onClick={() => dialogRef.requestClose()}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Add agent" className="w-full max-w-md rounded-2xl border border-default bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-brand" aria-hidden />
            <h2 className="text-sm font-semibold text-primary">Add agent</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-primary"><X className="w-4 h-4" aria-hidden /></button>
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-surface-raised border border-default mb-4">
          {([["existing", "Existing user"], ["new", "New user"]] as const).map(([v, label]) => (
            <button key={v} type="button" onClick={() => { setMode(v); setError(null); }}
              className={`text-xs font-medium py-1.5 rounded-md transition-colors ${mode === v ? "bg-ember-400 text-[#09090B]" : "text-secondary hover:text-brand"}`}>
              {label}
            </button>
          ))}
        </div>

        {invite ? (
          <div className="space-y-3">
            <p className="text-xs text-primary">
              {invite.email} has their own account, so they join by accepting an invitation. Send them this link — they
              open it while signed in as {invite.email} and accept.
            </p>
            <div className="flex items-center gap-2">
              <input aria-label="Invitation link" readOnly value={invite.url} onFocus={(e) => e.currentTarget.select()}
                className="flex-1 rounded-lg bg-base border border-default px-3 py-2 text-[11px] text-primary" />
              <button type="button"
                onClick={async () => {
                  try { await navigator.clipboard.writeText(invite.url); setCopied(true); } catch { setCopied(false); setError("Your browser blocked copying. Select the link above and copy it by hand."); }
                }}
                className="flex items-center gap-1 rounded-lg border border-default px-2.5 py-2 text-[11px] text-secondary hover:text-brand">
                {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
            <p className="text-[10px] text-muted">
              They appear on the team once they accept. Set their {product} access from the team list after that.
            </p>
            <button type="button"
              onClick={() => { onAdded(`Invitation created for ${invite.email}. They join when they accept it.`); onClose(); }}
              className="w-full rounded-lg bg-ember-400 text-[#09090B] font-semibold text-xs py-2 hover:bg-ember-300 transition-colors">
              Done
            </button>
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-secondary mb-1">Email</label>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
              <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoFocus placeholder="person@company.com"
                className="w-full rounded-lg bg-base border border-default pl-8 pr-3 py-2 text-xs text-primary placeholder:text-muted" />
            </div>
            <p className="text-[10px] text-muted mt-1">
              {mode === "existing"
                ? `They already have an Elostate / ${product} account. If they aren't on a team yet, you'll get an invitation link to send them.`
                : "No account yet — they'll be created with the team password below and set their own on first login."}
            </p>
          </div>

          {mode === "new" && (
            <div>
              <label className="block text-[11px] font-medium text-secondary mb-1">Full name</label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
                <input aria-label="Jane Ramirez" value={fullName} onChange={(e) => setFullName(e.target.value)} type="text" maxLength={120} placeholder="Jane Ramirez"
                  className="w-full rounded-lg bg-base border border-default pl-8 pr-3 py-2 text-xs text-primary placeholder:text-muted" />
              </div>
              <p className="text-[10px] text-muted mt-1">
                How they appear on the team list and the leaderboard. Leave blank and we&apos;ll fall back to the part
                of their email before the @ — which usually reads like <span className="text-secondary">jramirez92</span>.
              </p>
            </div>
          )}

          {mode === "new" && (
            <div>
              <label className="block text-[11px] font-medium text-secondary mb-1">Team password (their first login)</label>
              {passwordsFailed ? (
                <LoadFailedLine onRetry={loadPasswords} className="text-[11px] text-muted py-2">Couldn&apos;t load the team passwords.</LoadFailedLine>
              ) : passwords === null ? (
                <div className="flex items-center gap-2 text-[11px] text-muted py-2"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading…</div>
              ) : passwords.length === 0 ? (
                <p className="text-[11px] text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-2.5 py-2">
                  No team password yet — create one with <span className="font-semibold">Team passwords</span> first, then add the user.
                </p>
              ) : (
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
                  <select aria-label="Team password" value={teamPasswordId} onChange={(e) => setTeamPasswordId(e.target.value)}
                    className="w-full appearance-none rounded-lg bg-base border border-default pl-8 pr-3 py-2 text-xs text-primary">
                    {passwords.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-secondary mb-1">{product} access</label>
            <div className="flex items-center gap-1.5">
              {([[null, "None"], ["staff", "Staff"], ["admin", "Admin"]] as const).map(([v, label]) => (
                <button key={String(v)} type="button" onClick={() => setCoachRole(v)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${coachRole === v ? "border-ember-400/50 bg-ember-400/10 text-brand" : "border-default text-secondary hover:text-primary"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}

          <button type="submit" disabled={busy || (mode === "new" && (passwords?.length ?? 0) === 0)}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-ember-400 text-[#09090B] font-semibold text-xs py-2 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-ember-300 transition-colors">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <UserPlus className="w-3.5 h-3.5" aria-hidden />}
            Add to team
          </button>
        </form>
        )}
      </div>
    </div>
  );
}
