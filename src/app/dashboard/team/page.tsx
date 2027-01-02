"use client";

import Link from "next/link";
import TopBar from "@/components/layout/TopBar";
import { LearningHint } from "@/components/learning/LearningHint";
import { useCompanyName } from "@/lib/hooks/useCompany";
import { supabaseEnabled } from "@/lib/supabase/client";
import { siteUrl } from "@/lib/siteUrl";
import { fetchTeam, type TeamMember, type TeamInvitation } from "@/lib/data/team";
import { InviteMemberDialog } from "@/components/team/InviteMemberDialog";
import { TeamCsvImport } from "@/components/team/TeamCsvImport";
import { useCurrentUserRole } from "@/lib/hooks/useCurrentUserRole";
import { isAdminRole, orgTierLabel, ORG_ROLE_OPTIONS } from "@/lib/roles";
import {
  AlertTriangle,
  Copy,
  Check,
  KeyRound,
  Loader2,
  Mail,
  ShieldOff,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useConfirmDialog, usePromptDialog } from "@/components/ui/usePromptDialog";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useDialog } from "@/components/ui/useDialog";
import { formatInTimeZone } from "@/lib/datetime/format";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

// A refusal the server sent without a sentence (a bare 4xx). sendJson already words no answer and a signed-out answer,
// so this is the one case left; it was "Something went wrong — try again.", which says nothing true (sweep 2026-12-25).
const REFUSED_NO_REASON = "The server turned this down without saying why. Try again in a moment.";

// useSearchParams() needs a Suspense boundary or the page fails to prerender (missing-suspense-with-csr-bailout).
export default function TeamPage() {
  return (
    <Suspense fallback={null}>
      <TeamInner />
    </Suspense>
  );
}

function TeamInner() {
  const companyName = useCompanyName();
  const amAdmin = isAdminRole(useCurrentUserRole()); // only an admin sees the org-role (tier) assignment control
  const [members, setMembers] = useState<TeamMember[]>([]);
  /**
   * The department list and who is in which, loaded ONCE for the page rather than per row.
   *
   * `null` on either means the read failed, which is not the same as "there are no departments"
   * — the row shows nothing rather than an empty picker that looks like a company with no
   * departments set up.
   */
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }> | null>(null);
  const [deptByMember, setDeptByMember] = useState<Record<string, string[]> | null>(null);
  /**
   * Reporting lines (RSS Phase 0, docs/rss). `null` = not loaded or the read failed — the manager control
   * hides rather than offering "No manager" for someone who may have one. `managerNote` carries the
   * server's reason when the column does not exist yet (migration 0272), shown once to admins.
   */
  const [managerByMember, setManagerByMember] = useState<Record<string, string | null> | null>(null);
  const [managerNote, setManagerNote] = useState<string | null>(null);
  // The database's verdict on whether reporting lines are in force, and who is keeping them off (0287). Shown to admins.
  const [tree, setTree] = useState<{ active: boolean; blockers: string[] } | null>(null);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // The team has been read once: a later failed read keeps that list on screen, said as from before, rather than
  // blanking it (supervisor round 34: a failed read after a revoke emptied the page).
  const [loaded, setLoaded] = useState(false);
  const [inviting, setInviting] = useState(false);

  // Says whether the team was read, so a caller never claims "read again" when it was not (supervisor round 34).
  const refresh = async (): Promise<boolean> => {
    setLoading(true);
    setError("");
    const snap = await fetchTeam();
    if (snap.mode !== "live-error") setMembers(snap.members);
    // Best-effort and independent: a failure here costs the department control, not the roster.
    void (async () => {
      try {
        const [d, a] = await Promise.all([
          fetch("/api/departments"),
          fetch("/api/team/departments"),
        ]);
        setDepartments(d.ok ? ((await d.json()).departments ?? []) : null);
        setDeptByMember(a.ok ? ((await a.json()).byMember ?? {}) : null);
      } catch {
        setDepartments(null);
        setDeptByMember(null);
      }
    })();
    // Reporting lines: best-effort and independent, same as departments.
    void (async () => {
      try {
        const r = await fetch("/api/team/managers");
        const j = (await r.json().catch(() => null)) as
          | { available: true; byMember: Record<string, string | null>; tree?: { active: boolean; blockers: string[] } | null }
          | { available: false; reason: string }
          | null;
        if (r.ok && j?.available) {
          setManagerByMember(j.byMember);
          setManagerNote(null);
          setTree(j.tree ?? null);
        } else {
          setManagerByMember(null);
          setManagerNote(j && !j.available ? j.reason : null);
        }
      } catch {
        setManagerByMember(null);
      }
    })();
    // §3.4 / A14: a failed load must NOT render as the "onboarding hasn't
    // completed" empty state. fetchTeam now flags a query failure as
    // "live-error" (distinct from "live-empty"); show it honestly.
    if (snap.mode === "live-error") {
      setError(
        snap.unreachable
          ? loaded
            ? "Couldn't reach the server to read the team again, so the list below is from before."
            : "Couldn't reach the server to load the team. Check the connection, then try again."
          : loaded
            ? "Couldn't read the team again: the database rejected the request, so the list below is from before."
            : "Couldn't load the team — the database rejected the request. If it keeps failing, it is likely an access-policy issue."
      );
      setLoading(false);
      return false;
    }
    setInvitations(snap.invitations);
    setLoaded(true);
    setLoading(false);
    return true;
  };

  useEffect(() => {
    if (supabaseEnabled) refresh();
    else setLoading(false);
    // Once, on mount: refresh is rebuilt every render, and listing it would read the team again after every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchParams = useSearchParams();
  // Consume ?new=1 exactly once. Without removing it from the
  // URL, any subsequent re-render where searchParams re-resolves
  // would re-open the invite modal even after the user has
  // dismissed it. (Audit finding: re-fire bug — user closes the
  // modal, sees it pop back up after typing elsewhere on the
  // page.)
  const handledNewParam = useRef(false);
  const [failedInvites, setFailedInvites] = useState<string[]>([]);
  useEffect(() => {
    if (handledNewParam.current) return;
    if (searchParams.get("new") === "1" && supabaseEnabled) {
      handledNewParam.current = true;
      setInviting(true);
      const url = new URL(window.location.href);
      url.searchParams.delete("new");
      window.history.replaceState({}, "", url.toString());
    }
    // Consume ?inviteFailed=email1,email2 (set by the onboarding
    // wizard when one or more invites failed to create). Surface
    // them at the top of the team page so the founder can retry.
    const failedParam = searchParams.get("inviteFailed");
    if (failedParam) {
      const emails = failedParam.split(",").filter(Boolean);
      if (emails.length > 0) {
        setFailedInvites(emails);
        const url = new URL(window.location.href);
        url.searchParams.delete("inviteFailed");
        window.history.replaceState({}, "", url.toString());
      }
    }
  }, [searchParams]);

  const pendingInvites = invitations.filter(
    (i) => !i.acceptedAt && !i.revokedAt && new Date(i.expiresAt) > new Date()
  );

  return (
    <div className="min-h-screen bg-base">
      <TopBar title="Team" subtitle={`${companyName} · Members + invitations`} />

      <div className="p-6 max-w-5xl mx-auto space-y-6">
        {!supabaseEnabled && (
          <div className="glass-card p-6 text-center">
            <AlertTriangle className="w-5 h-5 text-yellow-300 mx-auto mb-2" />
            <p className="text-sm text-primary mb-1">Live mode required</p>
            <p className="text-xs text-muted max-w-md mx-auto">
              Team management requires the database. Configure Supabase to invite members.
            </p>
          </div>
        )}

        {supabaseEnabled && failedInvites.length > 0 && (
          <div className="glass-card p-4 border border-amber-400/40 bg-amber-400/5">
            <p className="text-sm font-semibold text-brand mb-2 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-300" aria-hidden />
              {failedInvites.length} invite
              {failedInvites.length === 1 ? "" : "s"} from onboarding didn&apos;t
              land
            </p>
            <p className="text-xs text-primary leading-relaxed mb-3">
              Either the email was already a member, the address was invalid,
              or the server rejected the request. Re-invite them from the
              Invite button below if you want to try again.
            </p>
            <ul className="text-xs font-mono text-primary bg-base/40 rounded-md p-2 space-y-1">
              {failedInvites.map((email) => (
                <li key={email}>· {email}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setFailedInvites([])}
              className="mt-3 text-[11px] text-brand hover:text-brand/80 underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {supabaseEnabled && (
          <>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted">
                  {members.length} member{members.length === 1 ? "" : "s"} ·{" "}
                  {pendingInvites.length} pending invite
                  {pendingInvites.length === 1 ? "" : "s"}
                </p>
              </div>
              <LearningHint
                category="Team · Invite"
                title="Invite member"
                whatItIs="Opens the invite dialog. Generates a unique invite link tied to a specific email + role; the invitee clicks it, lands in auth, and joins this company on accept. Pending invites show on this page until accepted or revoked."
                why="Role is set at invite time because role gates what each user can see and do across the System. CEO/COO/admin see leadership readouts; member doesn't. Support agent gates the C.A.R.E inbox. Getting the role right at invite time prevents downstream confusion."
                how="Click. Type the teammate's email. Pick a role that matches what they'll actually do. Send. Copy the invite link separately if you want to share it via DM. Revoke any time before they accept."
                principle="Role is permissioning that's also pedagogy. A user's role signals what part of the System they're responsible for."
              >
                <button
                  type="button"
                  onClick={() => setInviting(true)}
                  className="flex items-center gap-2 bg-ember-400 hover:bg-ember-500 text-[#09090B] font-semibold px-4 py-2 rounded-lg transition-all text-xs"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Invite member
                </button>
              </LearningHint>
            </div>

            {/* RSS Phase 9 (Gong F2.8): bulk add with managers. Admins only; the route checks again. */}
            {amAdmin && <TeamCsvImport onDone={() => void refresh()} />}

            {/* A reload after the first keeps the list on screen: hiding it unmounted every row, and with it an open
                dialog and what was typed in it (sweep 2026-12-25). */}
            {loading && !loaded && (
              <div className="flex items-center justify-center gap-2 text-xs text-muted py-10">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
              </div>
            )}

            {/* Try again reads the team once more (2026-12-24 sweep: it said "Refresh to retry", reloading the page). */}
            {!loading && error && (
              <LoadFailedLine onRetry={() => void refresh()} className="text-xs text-red-400">{error}</LoadFailedLine>
            )}

            {(loaded || (!loading && !error)) && (
              <>
                <Section title={`Members (${members.length})`}>
                  {members.length === 0 ? (
                    <p className="text-xs text-muted py-6 text-center">
                      No active members. This usually means onboarding hasn&apos;t
                      completed.
                    </p>
                  ) : (
                    <div className="divide-y divide-default">
                      {amAdmin && managerNote && <p className="py-2 text-[11px] text-muted">{managerNote}</p>}
                      {amAdmin && tree && !tree.active && tree.blockers.length > 0 && (
                        <div className="py-2 text-[11px]" role="status">
                          <p className="text-primary">
                            Reporting lines aren&apos;t in force yet: Sales Coach managers still see the whole company until every
                            rep has a manager. Still without one:{" "}
                            {tree.blockers.map((id) => members.find((m) => m.id === id)?.fullName ?? "a member").join(", ")}.
                          </p>
                          <p className="text-muted">Set a manager for each, or change their Sales Coach role if they aren&apos;t a rep.</p>
                        </div>
                      )}
                      {members.map((m) => (
                        <MemberRow
                          key={m.id}
                          member={m}
                          amAdmin={amAdmin}
                          team={members}
                          managerId={managerByMember ? (managerByMember[m.id] ?? null) : undefined}
                          departments={departments}
                          memberDepartmentIds={deptByMember?.[m.id] ?? (deptByMember ? [] : null)}
                          onChanged={refresh}
                          onRemoved={refresh}
                        />
                      ))}
                    </div>
                  )}
                </Section>

                <Section title={`Pending invitations (${pendingInvites.length})`}>
                  {pendingInvites.length === 0 ? (
                    <p className="text-xs text-muted py-6 text-center">
                      No pending invitations.
                    </p>
                  ) : (
                    <div className="divide-y divide-default">
                      {pendingInvites.map((i) => (
                        <InviteRow key={i.id} invitation={i} onRevoked={refresh} />
                      ))}
                    </div>
                  )}
                </Section>

                {invitations.filter((i) => i.acceptedAt || i.revokedAt).length > 0 && (
                  <Section title="History">
                    <div className="divide-y divide-default">
                      {invitations
                        .filter((i) => i.acceptedAt || i.revokedAt)
                        .slice(0, 20)
                        .map((i) => (
                          <HistoryRow key={i.id} invitation={i} />
                        ))}
                    </div>
                  </Section>
                )}
              </>
            )}
          </>
        )}
      </div>

      <InviteMemberDialog
        open={inviting}
        onClose={() => setInviting(false)}
        onInvited={refresh}
        companyName={companyName}
        canInviteAdmin={amAdmin}
      />
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="glass-card p-5">
      <h2 className="text-sm font-semibold text-primary mb-4">{title}</h2>
      {children}
    </div>
  );
}

function MemberRow({
  member,
  amAdmin,
  team,
  managerId,
  departments,
  memberDepartmentIds,
  onChanged,
  onRemoved,
}: {
  member: TeamMember;
  amAdmin: boolean;
  /** Everyone on the roster — the choices for this member's manager. */
  team: TeamMember[];
  /** Who this member reports to: an id, null for nobody, or undefined when reporting lines didn't load. */
  managerId: string | null | undefined;
  /** The company's departments, or null when that read failed. */
  departments: Array<{ id: string; name: string }> | null;
  /**
   * This member's departments. `null` means the assignment read failed — NOT that they are in
   * none. The control is hidden in that case rather than offering to add someone to a department
   * they may already be in.
   */
  memberDepartmentIds: string[] | null;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [busy, setBusy] = useState(false);
  const [savingRole, setSavingRole] = useState(false);
  const [savingManager, setSavingManager] = useState(false);
  const [savingDepts, setSavingDepts] = useState(false);
  const [resetting, setResetting] = useState(false);
  // The generated password is shown ONCE, in a panel the admin can copy from — never a toast. A credential that
  // auto-dismisses after four seconds is a credential the admin has to ask for again.
  const [reset, setReset] = useState<{ password: string; forced: boolean; note?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // The password is shown once: a stray Escape or click outside before it is copied is held once, like typed text
  // (cross-exam round 29). "Done" and a second close still close at once.
  const resetRef = useDialog(() => setReset(null), !!reset, {
    holds: () => !copied,
    note: "Kept open so you don't lose the password: it is shown only once. Press Escape or click outside again to close without it.",
  });
  const toast = useToast();

  const resetPassword = async () => {
    if (!(await confirm({ title: `Reset the password for ${member.fullName ?? "this member"}?`, description: "Their current password stops working immediately.", confirmLabel: "Reset password" }))) return;
    setResetting(true);
    const res = await sendJson("/api/team/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: member.id }),
    });
    setResetting(false);
    const data = res.j as
      | { password?: string; mustChangeOnLogin?: boolean; error?: string }
      | null;
    // The 500-with-a-password case is deliberate, not a bug: the credential HAS changed, so swallowing it would
    // leave this person locked out holding nothing. Show it, and say the rotation wasn't forced.
    if (data?.password) {
      setCopied(false);
      setReset({ password: data.password, forced: data.mustChangeOnLogin === true, note: res.ok ? undefined : data.error });
      return;
    }
    // No answer: the password may have been changed without the new one reaching this screen. Resetting again is the way
    // to get a password to hand over (it replaces whatever the lost answer set).
    if (res.unknown) {
      toast.error(UNSURE_TITLE, "The server did not answer, so the password may have been reset without showing you the new one. Reset it again to get a password you can hand over.");
      return;
    }
    toast.error("Couldn't reset the password", data?.error ?? REFUSED_NO_REASON);
  };
  // Multi-factor sign-in (2026-11-23): remove a member's authenticators after a lost phone. Same visibility as the
  // password reset; the route refuses self and admin targets too.
  const [resettingCodes, setResettingCodes] = useState(false);
  const resetCodes = async () => {
    if (!(await confirm({ title: `Remove ${member.fullName ?? "this member"}'s authenticator apps?`, description: "They'll sign in with their password alone until they set codes up again.", confirmLabel: "Remove apps" }))) return;
    setResettingCodes(true);
    const res = await sendJson("/api/team/mfa-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: member.id }) });
    setResettingCodes(false);
    const data = res.j as { removed?: number; error?: string } | null;
    if (!res.ok) {
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't reset sign-in codes", data?.error ?? REFUSED_NO_REASON);
      return;
    }
    toast.success(data?.removed ? "Sign-in codes removed" : "This member had no authenticator set up");
  };
  // Set who this member reports to (RSS Phase 0, Gong F2.4). Admin-only, enforced server-side; the server
  // refuses self, another company and loops with a sentence, and the database refuses them again.
  const setManager = async (next: string) => {
    const managerIdNext = next === "" ? null : next;
    if (managerIdNext === (managerId ?? null)) return;
    setSavingManager(true);
    const res = await sendJson("/api/team/set-manager", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: member.id, managerId: managerIdNext }),
    });
    setSavingManager(false);
    if (res.ok) {
      const who = team.find((t) => t.id === managerIdNext)?.fullName;
      toast.success("Reporting line updated", managerIdNext ? `${member.fullName ?? "Member"} now reports to ${who ?? "them"}.` : `${member.fullName ?? "Member"} has no manager set.`);
      onChanged();
    } else {
      const data = res.j as { error?: string } | null;
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't set the manager", data?.error ?? REFUSED_NO_REASON);
    }
  };
  // Change this member's org tier (the `role` field). Admin-only, enforced server-side; C-Suite = admin authority.
  const setOrgRole = async (role: string) => {
    if (role === member.role) return;
    setSavingRole(true);
    const res = await sendJson("/api/team/set-role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: member.id, role }),
    });
    setSavingRole(false);
    if (res.ok) {
      toast.success("Role updated", `${member.fullName ?? "Member"} is now ${orgTierLabel(role)}.`);
      onChanged();
    } else {
      const data = res.j as { error?: string } | null;
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't change the role", data?.error ?? REFUSED_NO_REASON);
    }
  };
  /**
   * Put this member in a department, or take them out of one.
   *
   * WHY THIS CONTROL EXISTS. `profile_departments` has had a table, RLS, a read and two writers
   * since 0055 and no caller, so it has been permanently empty — and `autoRoute`'s rule R3 (send
   * an upload to the uploader's own department) has never been able to fire. Its silence is
   * invisible: the rule trace records R3 only when it matched.
   *
   * The server computes the diff and reports what actually holds afterwards, which is why the
   * response's `departmentIds` is used rather than the optimistic set — a partial save must leave
   * the row showing what is true, not what was asked for.
   */
  const setDepartment = async (departmentId: string, join: boolean) => {
    if (memberDepartmentIds === null) return;
    const next = join
      ? [...memberDepartmentIds, departmentId]
      : memberDepartmentIds.filter((d) => d !== departmentId);
    setSavingDepts(true);
    const res = await sendJson("/api/team/departments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: member.id, departmentIds: next }),
    });
    setSavingDepts(false);
    const data = res.j as
      | { error?: string; departmentIds?: string[] | null }
      | null;
    if (res.ok) {
      const name = departments?.find((d) => d.id === departmentId)?.name ?? "that department";
      toast.success(
        join ? "Added to the department" : "Removed from the department",
        join
          ? `${member.fullName ?? "They"} will now have uploads routed to ${name} when nothing else matches.`
          : `${member.fullName ?? "They"} are no longer in ${name}.`
      );
      onChanged();
      return;
    }
    toast.error(
      res.unknown ? UNSURE_TITLE : "Couldn't save the department",
      data?.error ?? REFUSED_NO_REASON
    );
    if (res.unknown) onChanged();
    // A partial save returns what actually holds; refresh so the row stops showing the request.
    if (data?.departmentIds) onChanged();
  };

  const remove = async () => {
    if (!(await confirm({ title: `Remove ${member.fullName ?? "this member"}?`, description: "They lose access; their calls and history stay.", confirmLabel: "Remove" }))) return;
    setBusy(true);
    const res = await sendJson(`/api/team?memberId=${encodeURIComponent(member.id)}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (res.ok) {
      onRemoved();
      return;
    }
    // §3.4: a failed removal must be VISIBLE. This handler used to swallow
    // failures — which masked the route's own false-ok bug for weeks (the member
    // silently stayed). Route errors are honest now (403 not-admin / 404 not in
    // company); show them.
    const data = res.j;
    toast.error(
      res.unknown ? UNSURE_TITLE : "Couldn't remove the member",
      data?.error ?? REFUSED_NO_REASON
    );
  };
  const initials = (member.fullName ?? "?")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="flex items-center justify-between py-3 gap-2">
      {confirmDialog}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-ember-400 to-[#FDE047] flex items-center justify-center text-xs font-bold text-white shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <p className="text-sm text-primary truncate">{member.fullName ?? "—"}</p>
          <p className="text-[10px] text-muted font-mono truncate">
            {orgTierLabel(member.role)} · joined {formatInTimeZone(member.createdAt, undefined, "date")}
            {managerId !== undefined && (
              <> · {managerId ? `reports to ${team.find((t) => t.id === managerId)?.fullName ?? "a former member"}` : "no manager set"}</>
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {amAdmin && (
          <select
            value={ORG_ROLE_OPTIONS.some((o) => o.role === member.role) ? member.role : ""}
            onChange={(e) => void setOrgRole(e.target.value)}
            disabled={savingRole}
            aria-label={`Set org role for ${member.fullName ?? "member"}`}
            title="Set org role (tier)"
            className="text-[11px] bg-base border border-default rounded-md px-1.5 py-1 text-secondary focus:outline-none focus:border-strong disabled:opacity-50 max-w-[9rem]"
          >
            {/* Show a current non-standard role (e.g. the onboarding 'admin') as a disabled hint, so the tier still reads. */}
            {!ORG_ROLE_OPTIONS.some((o) => o.role === member.role) && (
              <option value="" disabled>
                {orgTierLabel(member.role)}
              </option>
            )}
            {ORG_ROLE_OPTIONS.map((o) => (
              <option key={o.role} value={o.role}>
                {o.role === o.tier ? o.role : `${o.role} — ${o.tier}`}
              </option>
            ))}
          </select>
        )}
        {/* REPORTS TO (RSS Phase 0). Hidden when reporting lines didn't load (undefined), so "No manager"
            is never offered for someone who may have one. Setting it changes nobody's visibility yet:
            that switch is per company, later (docs/rss/docs/07-BUILD-ORDER.md, Phase 0 step 8). */}
        {amAdmin && managerId !== undefined && (
          <select
            value={managerId ?? ""}
            onChange={(e) => void setManager(e.target.value)}
            disabled={savingManager}
            aria-label={`Set who ${member.fullName ?? "this member"} reports to`}
            title="Reports to"
            className="text-[11px] bg-base border border-default rounded-md px-1.5 py-1 text-secondary focus:outline-none focus:border-strong disabled:opacity-50 max-w-[9rem]"
          >
            <option value="">No manager</option>
            {team
              .filter((t) => t.id !== member.id)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  Reports to {t.fullName ?? "—"}
                </option>
              ))}
          </select>
        )}
        {/*
          DEPARTMENTS. Admin-only, and hidden entirely when either read failed — an empty picker
          would read as "this company has no departments", which is the reassuring-lie shape this
          codebase has spent the day removing.

          A multi-select rather than a dropdown, because a person can be in several, and the
          server diffs rather than replacing so `assigned_by`/`assigned_at` stay true for rows that
          did not change.
        */}
        {/*
          A company with NO departments gets a link, not silence. Hiding the control entirely is
          correct — there is nothing to assign to — but it leaves an admin wondering where it went,
          and the answer is one page away (§6 item 5a: a dead end is not a flowing state).
        */}
        {amAdmin && departments !== null && departments.length === 0 && (
          <Link
            href="/dashboard/settings/departments"
            className="text-[11px] text-muted underline hover:text-primary"
            title="Departments route a person's uploads when nothing else in the upload says where they belong"
          >
            Add a department
          </Link>
        )}
        {amAdmin && departments !== null && departments.length > 0 && memberDepartmentIds !== null && (
          <details className="relative">
            <summary
              className="cursor-pointer list-none text-[11px] bg-base border border-default rounded-md px-1.5 py-1 text-secondary hover:border-strong max-w-[9rem] truncate"
              title="Departments — routes this person's uploads when nothing else matches"
            >
              {memberDepartmentIds.length === 0
                ? "No department"
                : memberDepartmentIds.length === 1
                  ? (departments.find((d) => d.id === memberDepartmentIds[0])?.name ?? "1 department")
                  : `${memberDepartmentIds.length} departments`}
            </summary>
            <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-default bg-surface p-2 shadow-lg">
              <p className="mb-1.5 px-1 text-[10px] leading-relaxed text-muted">
                A file this person uploads is filed here when nothing else in the upload says where
                it belongs.
              </p>
              {departments.map((d) => {
                const inIt = memberDepartmentIds.includes(d.id);
                return (
                  <label
                    key={d.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-secondary hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={inIt}
                      disabled={savingDepts}
                      onChange={() => void setDepartment(d.id, !inIt)}
                      aria-label={`${inIt ? "Remove" : "Add"} ${member.fullName ?? "member"} ${inIt ? "from" : "to"} ${d.name}`}
                      className="accent-ember-400"
                    />
                    <span className="truncate">{d.name}</span>
                  </label>
                );
              })}
            </div>
          </details>
        )}
        {/* Admin-only, and hidden for admin rows — which also hides the admin's OWN row, since an admin's row is
            an admin row. Matches the route, where a self-reset is 400 and an admin target is 403. */}
        {amAdmin && !isAdminRole(member.role) && (
          <button
            type="button"
            onClick={() => void resetPassword()}
            disabled={resetting}
            className="flex items-center gap-1.5 text-xs text-muted hover:text-brand disabled:opacity-40 p-2 -m-2"
            aria-label={`Reset password for ${member.fullName ?? ""}`.trim()}
            title="Reset password"
          >
            {resetting ? (
              <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound aria-hidden="true" className="w-3.5 h-3.5" />
            )}
          </button>
        )}
        {amAdmin && !isAdminRole(member.role) && (
          <button
            type="button"
            onClick={() => void resetCodes()}
            disabled={resettingCodes}
            className="flex items-center gap-1.5 text-xs text-muted hover:text-brand disabled:opacity-40 p-2 -m-2"
            aria-label={`Reset sign-in codes for ${member.fullName ?? ""}`.trim()}
            title="Reset sign-in codes"
          >
            {resettingCodes ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> : <ShieldOff aria-hidden="true" className="w-3.5 h-3.5" />}
          </button>
        )}
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className="flex items-center gap-1.5 text-xs text-muted hover:text-red-400 disabled:opacity-40 p-2 -m-2"
          aria-label={`Remove member ${member.fullName ?? ""}`.trim()}
          title="Remove member"
        >
          <UserMinus aria-hidden="true" className="w-3.5 h-3.5" />
        </button>
      </div>

      {reset && (
        <div className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[80] flex items-center justify-center p-4 bg-black/60" onClick={() => resetRef.requestClose()}>
          <div ref={resetRef} role="dialog" aria-modal="true" aria-label="Temporary password" className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <KeyRound className="w-4 h-4 text-brand" aria-hidden />
              <h2 className="text-sm font-semibold text-primary">
                Temporary password for {member.fullName ?? "this member"}
              </h2>
            </div>

            <p className="text-[11px] text-secondary mb-2">
              Shown once. Copy it now — we don&apos;t store it, and closing this box loses it.
            </p>

            <div className="flex items-center gap-2 rounded-lg bg-base border border-white/10 px-3 py-2 mb-3">
              <code className="text-sm text-primary font-mono tracking-wide select-all flex-1 break-all">{reset.password}</code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(reset.password).then(
                    () => setCopied(true),
                    // Clipboard can be denied (insecure origin, permissions). Say so instead of a silent no-op —
                    // the admin would otherwise paste whatever was on the clipboard before.
                    () => toast.error("Couldn't copy", "Select the password and copy it manually."),
                  );
                }}
                className="text-muted hover:text-brand shrink-0"
                aria-label="Copy password"
                title="Copy"
              >
                {copied ? <Check aria-hidden className="w-4 h-4 text-emerald-400" /> : <Copy aria-hidden className="w-4 h-4" />}
              </button>
            </div>

            {reset.forced ? (
              <p className="text-[11px] text-secondary">
                They&apos;ll be asked to choose their own password the first time they sign in, so this one stops
                working straight away.
              </p>
            ) : (
              <p className="text-[11px] text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-2.5 py-2">
                {reset.note ?? "The password was reset, but we couldn't force a change on first login."} Ask them to
                change it themselves in Settings.
              </p>
            )}

            <button
              type="button"
              onClick={() => setReset(null)}
              className="mt-4 w-full rounded-lg bg-ember-400 text-[#09090B] font-semibold text-xs py-2 hover:bg-ember-300 transition-colors"
            >
              Done — I&apos;ve copied it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function InviteRow({
  invitation,
  onRevoked,
}: {
  invitation: TeamInvitation;
  onRevoked: () => Promise<boolean> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const [ask, promptDialog] = usePromptDialog();

  // Canonical origin, not window.location.origin — an invite link copied from a preview/marketing
  // deployment must still point at the real app (same origin-drift class as the recovery-redirect
  // bug; audit 2026-08-16, #6). siteUrl() is client-safe and has a production fallback.
  const inviteUrl = `${siteUrl()}/invite/${invitation.code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can reject (denied permission / insecure context). Don't
      // leave the user thinking the copy worked — the whole point is sharing
      // the link. Show the URL so they can copy it manually.
      toast.error("Couldn't copy the link", inviteUrl);
    }
  };

  // Revoked from inside the dialog, so a refusal keeps the reason typed (cross-exam round 30).
  const revoke = async () => {
    await ask({
      title: "Revoke this invitation",
      submitLabel: "Revoke",
      fields: [
        {
          name: "reason",
          label: "Reason",
          defaultValue: "Revoked by admin",
          validate: (s) => (s.trim() ? null : "Give a reason; it is kept with the invitation."),
        },
      ],
      submit: async (r) => revokeWith((r.reason ?? "").trim()),
      // Try again on a held revoke reads the list (sweep 2026-12-25: the only way on was to change the reason). A revoked
      // invitation leaves the pending list, and this row and its dialog with it; one still listed here was not revoked.
      recheck: async () => ((await onRevoked()) ? false : null),
    });
  };

  const revokeWith = async (reason: string): Promise<boolean | "unsure" | "absent"> => {
    setBusy(true);
    const res = await sendJson(
      `/api/team?invitationId=${encodeURIComponent(invitation.id)}&reason=${encodeURIComponent(reason)}`,
      { method: "DELETE" }
    );
    setBusy(false);
    if (res.ok) {
      onRevoked();
      return true;
    }
    // §3.4 + the 558ce56 lesson (MemberRow above): a failed revoke must be
    // VISIBLE. This branch used to be absent — a rejected revoke (403 not-admin
    // / 404 already gone / 500) silently stopped the spinner and left the invite
    // in the list, exactly the false-ok-in-the-UI class the member-remove fix
    // closed. Surface the route's honest error.
    const data = res.j;
    if (res.unknown) {
      // No answer: it may be revoked. The list is read again, so a revoked invitation moves to the revoked list and a
      // second press finds nothing left to revoke (supervisor round 31).
      const fresh = await onRevoked();
      toast.error(
        UNSURE_TITLE,
        fresh
          ? "The server did not answer, so the invitation may have been revoked. The list was read again: check it before revoking again."
          : "The server did not answer, so the invitation may have been revoked, and the list could not be read again. Press Try again in a moment and check it before revoking again.",
      );
      // A list read that worked and still lists this invitation (this row is still here) shows it was not revoked, so
      // the reason comes back with "Revoke again anyway"; a revoked one has left the list, and this row with it.
      return fresh ? "absent" : "unsure";
    }
    toast.error("Couldn't revoke the invitation", data?.error ?? REFUSED_NO_REASON);
    return false;
  };

  return (
    <div className="py-3">
      {promptDialog}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-col sm:flex-row">
        <div className="min-w-0 w-full sm:w-auto">
          <p className="text-sm text-primary flex items-center gap-2 flex-wrap min-w-0">
            <Mail className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
            <span className="truncate">{invitation.email}</span>
            <span className="text-[10px] uppercase tracking-widest text-violet-300 bg-violet-500/10 border border-violet-500/30 px-1.5 py-0.5 rounded-full shrink-0">
              {invitation.role}
            </span>
          </p>
          <p className="text-[10px] text-muted mt-1 font-mono">
            invited {formatInTimeZone(invitation.invitedAt, undefined, "date")} · expires{" "}
            {formatInTimeZone(invitation.expiresAt, undefined, "date")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copy}
            className="flex items-center gap-1.5 text-xs text-brand hover:text-primary border border-ember-400/30 hover:border-ember-400/60 px-2.5 py-1.5 rounded-lg transition-all"
            aria-label={`Copy invite link for ${invitation.email}`}
            title="Copy invite link"
          >
            <Copy aria-hidden="true" className="w-3 h-3" />
            {copied ? "Copied" : "Copy link"}
          </button>
          <button
            type="button"
            onClick={revoke}
            disabled={busy}
            className="text-xs text-muted hover:text-red-400 disabled:opacity-40 p-1.5"
            aria-label={`Revoke invitation for ${invitation.email}`}
            title="Revoke"
          >
            <ShieldOff aria-hidden="true" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function HistoryRow({ invitation }: { invitation: TeamInvitation }) {
  const status = invitation.acceptedAt
    ? { label: "accepted", color: "text-emerald-300" }
    : { label: "revoked", color: "text-muted" };
  return (
    <div className="py-2 flex items-center justify-between">
      <p className="text-xs text-secondary">
        {invitation.email} ·{" "}
        <span className="text-muted font-mono">{invitation.role}</span>
      </p>
      <p className={`text-[10px] uppercase tracking-widest ${status.color}`}>
        {status.label}
      </p>
    </div>
  );
}

