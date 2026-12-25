"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { useParams } from "next/navigation";
import Link from "next/link";
import TopBar from "@/components/layout/TopBar";
import { LearningHint } from "@/components/learning/LearningHint";
import { useToast } from "@/components/ui/toast";
import {
  ArrowLeft,
  Loader2,
  Pin,
  Plus,
  Trash2,
  Receipt,
  Users,
  Activity as ActivityIcon,
  StickyNote,
  ShieldAlert,
} from "lucide-react";
import {
  LIFECYCLE_LABEL,
  LIFECYCLE_TONE,
  PLAN_LABEL,
  SUBSCRIPTION_LABEL,
  type CrmAccount,
  type CrmActivityEvent,
  type CrmContact,
  type CrmInvoice,
  type CrmLifecycleStage,
  type CrmNote,
  type CrmSubscription,
} from "@/lib/crm/types";
import { sendJson, UNSURE_TITLE, MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { billingPeriodLabel } from "@/lib/crm/billingPeriod";

type Detail = {
  account: CrmAccount;
  subscription: CrmSubscription | null;
  subscriptions: CrmSubscription[];
  contacts: CrmContact[];
  notes: CrmNote[];
  invoices: CrmInvoice[];
  activity: CrmActivityEvent[];
};

const ACTIVITY_LABEL: Record<CrmActivityEvent["kind"], string> = {
  account_created: "Account created",
  lifecycle_changed: "Lifecycle changed",
  subscription_changed: "Subscription changed",
  invoice_issued: "Invoice issued",
  invoice_paid: "Invoice paid",
  contact_added: "Contact added",
  contact_removed: "Contact removed",
  note_added: "Note added",
  support_volume_spiked: "Support volume spiked",
  control_month_completed: "Control month completed",
  health_changed: "Health changed",
  owner_assigned: "Owner assigned",
};

export default function CrmAccountDetailPage() {
  const params = useParams();
  const toast = useToast();
  const accountId = params?.id as string;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  // A non-403 load failure (404 "Account not found", 500, network) must not leave `detail` null with
  // loading=false — the render guard `if (loading || !detail)` would then show "Loading…" FOREVER, an error
  // dressed as an infinite spinner. Track it so we render a real error state with retry instead.
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<
    "overview" | "contacts" | "subscription" | "activity" | "notes"
  >("overview");

  // Returns whether the account was read, so a write with no answer can tell "not in the list" from "not read".
  const load = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch(`/api/admin/crm/accounts/${accountId}`);
      if (res.status === 403) {
        setForbidden(true);
        return false;
      }
      if (!res.ok) {
        setLoadError(true); // 404/500/etc — an error, not a perpetual "Loading…"
        return false;
      }
      const data = (await res.json()) as Detail;
      setDetail(data);
      return true;
    } catch {
      setLoadError(true); // network — same, don't spin forever
      return false;
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) {
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Account" subtitle="Vendor back office" />
        <div className="p-6 max-w-3xl mx-auto">
          <div className="glass-card p-6 border-ember-800/40 bg-ember-800/[0.06]">
            <div className="flex items-center gap-2 mb-2">
              <ShieldAlert className="w-4 h-4 text-ember-300" aria-hidden />
              <h2 className="text-sm font-semibold text-primary">
                Vendor admin only
              </h2>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              CRM detail pages require CEO / COO / admin role.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (loadError && !detail) {
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Account" subtitle="Vendor back office" />
        <div className="p-6 max-w-3xl mx-auto">
          <div className="glass-card p-6">
            <h2 className="text-sm font-semibold text-primary mb-1">Couldn&apos;t load this account</h2>
            <p className="text-xs text-secondary leading-relaxed mb-3">
              A temporary error (or the account no longer exists) — not a stuck load.
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className="text-xs text-secondary underline hover:text-primary"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Only the FIRST load shows the spinner. A reload after a write (including one that got no answer, which reads the
  // account again so the "check before trying again" toast has something to check) keeps the page and its open forms
  // mounted: swapping it for the spinner threw away a typed note or contact the person may still need (cross-exam 27).
  if (!detail) {
    return (
      <div className="min-h-screen bg-base">
        <TopBar title="Account" subtitle="Loading…" />
        <div className="p-6 max-w-7xl mx-auto">
          <Loader2
            className="w-4 h-4 animate-spin text-muted"
            aria-hidden
          />
        </div>
      </div>
    );
  }

  const { account, subscription, contacts, notes, invoices, activity } =
    detail;

  return (
    <div className="min-h-screen bg-base">
      <TopBar
        title={`Account · ${account.id.slice(0, 8)}`}
        subtitle="Vendor back office"
      />
      <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5">
        <Link
          href="/dashboard/admin/crm"
          className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-primary"
        >
          <ArrowLeft className="w-3 h-3" aria-hidden /> Back to accounts
        </Link>

        {/* A reload that failed keeps the account on screen and says so (the "Couldn't load" card is for a first load). */}
        {loadError && !loading && (
          <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">
            The last refresh did not finish. What is shown is from the last load and may be out of date.
          </LoadFailedLine>
        )}

        {/* Hero */}
        <div className="glass-card p-5 flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-primary">
              Account
            </h1>
            <p className="text-xs font-mono text-muted mt-0.5">
              {account.companyId}
            </p>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${LIFECYCLE_TONE[account.lifecycleStage]}`}
              >
                {LIFECYCLE_LABEL[account.lifecycleStage]}
              </span>
              {subscription && (
                <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full border border-default bg-surface text-secondary">
                  {PLAN_LABEL[subscription.plan]} ·{" "}
                  {SUBSCRIPTION_LABEL[subscription.status]}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full border border-default bg-surface text-secondary">
                billing: {account.billingStatus}
              </span>
              {account.isTestAccount && (
                <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full border border-violet-500/40 bg-violet-500/10 text-violet-300">
                  test account
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <LifecycleSwitcher
              current={account.lifecycleStage}
              accountId={account.id}
              onChanged={() => void load()}
            />
            <button
              type="button"
              onClick={async () => {
                const res = await sendJson(`/api/admin/crm/accounts/${account.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    isTestAccount: !account.isTestAccount,
                  }),
                });
                if (!res.ok) {
                  if (res.unknown) void load();
                  toast.error(res.unknown ? UNSURE_TITLE : "Couldn't update the account", res.unknown ? MAY_HAVE_GONE_THROUGH : "Please try again.");
                  return;
                }
                void load();
              }}
              className="text-[10px] uppercase tracking-widest font-bold px-2 py-1 rounded border border-default bg-surface text-secondary hover:text-primary"
            >
              {account.isTestAccount
                ? "Mark as production"
                : "Mark as test account"}
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-default overflow-x-auto">
          {(
            [
              {
                key: "overview",
                label: "Overview",
                icon: ActivityIcon,
                hint: {
                  whatItIs: "The at-a-glance summary of this account — industry, size, health score, primary contact, lifecycle stage, account owner. The first thing you see when opening an account.",
                  why: "Vendor admin work is usually 'why is this account where it is?' Overview is the structured answer in one view: the basics + a quick activity pulse so context loads fast.",
                  how: "Land here, scan the basics, click into the right tab if you need to act. For deeper history, switch to Activity. For touch points, Contacts.",
                },
              },
              {
                key: "contacts",
                label: "Contacts",
                icon: Users,
                hint: {
                  whatItIs: "Every named contact on this account — full name, email, role, primary vs secondary. Add new contacts here; their email auto-attaches to any inbound C.A.R.E conversation from the same address.",
                  why: "Most vendor-customer relationships are with people, not companies. Tracking contacts lets the team know WHO they're talking to vs guessing from email signatures. When the primary contact churns, you see it.",
                  how: "Add contacts as the team meets them. Mark exactly ONE as primary (the system uses primary email as default reply target). Keep roles accurate so the team knows whether they're talking to ops, eng, or leadership.",
                  principle: "Relationships are with people. The contact list is how the team remembers WHO across turnover.",
                },
              },
              {
                key: "subscription",
                label: "Subscription",
                icon: Receipt,
                hint: {
                  whatItIs: "The account's plan + status — plan tier, seat count, MRR, subscription state (active / not_collecting / paused / cancelled). Per the constitution, billing is in the schema but NOT actively collecting during pilot; state stays 'not_collecting' until the team explicitly turns on live billing.",
                  why: "Billing data here is the SHAPE of what will land when collection turns on — not active charges yet. The honesty here matters: claiming MRR you haven't collected would corrupt the team's read of revenue.",
                  how: "Read to see how this account is configured for billing. Use Generate stub to produce paper invoices for bookkeeping while collection is off. When live billing turns on tenant-wide, this tab becomes the operational subscription surface.",
                  principle: "Subscription data is honest about the not-collecting state. Performing revenue you haven't collected is the failure mode this surface defeats.",
                },
              },
              {
                key: "activity",
                label: "Activity",
                icon: ActivityIcon,
                hint: {
                  whatItIs: "The chronological log of every event on this account — lifecycle changes, subscription updates, contact additions, notes appended. Each row is an immutable §3.1 chain event.",
                  why: "Without an audit trail, account state changes get re-litigated ('who moved this to churned and when?'). The activity log is the structural answer: it shows exactly who did what, when, with what reason.",
                  how: "Scan top-down for recent activity. Open older logs when investigating 'how did this account get to where it is.' Use the activity log as evidence in any vendor-side decision about the account's future.",
                  principle: "Append-only history is how vendor admin avoids re-litigating decisions. The log is the record.",
                },
              },
              {
                key: "notes",
                label: "Notes",
                icon: StickyNote,
                hint: {
                  whatItIs: "Free-form notes on this account — the team's read of the relationship, things worth remembering, context that doesn't fit in other tabs. Notes are append-only (no editing prior notes); new notes append to the bottom.",
                  why: "Salesforce-style structured fields can't capture nuance like 'CTO is skeptical about pricing but their CEO loves us.' Notes are where the human read lives. Append-only keeps the history honest: you can disagree with a prior note, but you can't erase it.",
                  how: "Write a note when something material changes (new contact joins, decision-maker shifts, pricing conversation happens). Date it implicitly via the chain. Future notes can reference and update without erasing.",
                  principle: "Append-only notes preserve the team's evolving read. Erasing history is the failure mode this defeats.",
                },
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <LearningHint
                key={t.key}
                category="CRM · Tab"
                title={t.label}
                whatItIs={t.hint.whatItIs}
                why={t.hint.why}
                how={t.hint.how}
                principle={"principle" in t.hint ? t.hint.principle : undefined}
              >
                <button
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 border-b-2 transition-colors shrink-0 ${
                    tab === t.key
                      ? "border-ember-400 text-primary"
                      : "border-transparent text-secondary hover:text-primary"
                  }`}
                >
                  <Icon className="w-3 h-3" aria-hidden />
                  {t.label}
                </button>
              </LearningHint>
            );
          })}
        </div>

        {tab === "overview" && (
          // key={account.id}: OverviewTab seeds its edit `form` from `account` via a once-only
          // useState initializer, and save() PATCHes `account.id` (the CURRENT prop) with those form
          // values. This page reads id from useParams and App Router preserves it across same-segment
          // /admin/crm/[id]→[id] nav — so without a key, editing account B could write account A's
          // field values (industry/email/healthScore…) to B. Latent today (crm links all come from the
          // list page; no account→account link), but keying per account makes it impossible up front.
          // Same App-Router-preservation class as the C.A.R.E deep-link + operations GateForm fixes.
          <OverviewTab
            key={account.id}
            account={account}
            contactCount={contacts.length}
            noteCount={notes.length}
            recentActivity={activity.slice(0, 6)}
            invoices={invoices}
            onChanged={() => void load()}
          />
        )}
        {tab === "contacts" && (
          <ContactsTab
            key={account.id}
            accountId={account.id}
            contacts={contacts}
            onChanged={() => load()}
          />
        )}
        {tab === "subscription" && (
          <SubscriptionTab
            // key per account (same App-Router-preservation defense as OverviewTab/ContactsTab above): this
            // tab seeds plan/status/seatCount/MRR from the subscription prop via once-only useState initializers,
            // so without a remount on an account→account switch it would PATCH account A's revenue values onto
            // account B. This was the one editable form the "cover ALL forms" keying missed.
            key={account.id}
            accountId={account.id}
            subscription={subscription}
            invoices={invoices}
            onChanged={() => void load()}
          />
        )}
        {tab === "activity" && <ActivityTab activity={activity} />}
        {tab === "notes" && (
          <NotesTab
            accountId={account.id}
            notes={notes}
            onChanged={() => load()}
          />
        )}
      </div>
    </div>
  );
}

// ─────────── Lifecycle switcher ──────────────────────────────

const LIFECYCLE_OPTIONS: CrmLifecycleStage[] = [
  "trial",
  "control_month",
  "activated",
  "paying",
  "at_risk",
  "churned",
  "archived",
];

function LifecycleSwitcher({
  current,
  accountId,
  onChanged,
}: {
  current: CrmLifecycleStage;
  accountId: string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const change = async (stage: CrmLifecycleStage) => {
    setBusy(true);
    const res = await sendJson(`/api/admin/crm/accounts/${accountId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lifecycleStage: stage }),
    });
    setBusy(false);
    // §3.4: a failed lifecycle change (the most important field) must be VISIBLE,
    // not silently dropped while the UI re-fetches and looks unchanged.
    if (!res.ok) {
      // No answer: the stage may have changed. The account is read again so the badge shows what holds (supervisor B2).
      if (res.unknown) onChanged();
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't change the lifecycle stage", res.unknown ? MAY_HAVE_GONE_THROUGH : "Please try again.");
      return;
    }
    if (res.j?.aiGuidanceOpened === false) {
      toast.warn("Saved, but AI features weren't switched on", "Set it to active again in a moment to retry.");
    }
    onChanged();
  };
  return (
    <LearningHint
      as="block"
      category="CRM · Lifecycle"
      title="Lifecycle stage switcher"
      whatItIs="A horizontal row of stage buttons (lead → trial → active → at_risk → churned, etc.). Clicking a different stage writes a lifecycle_changed chain event on this account immediately. The current stage is the highlighted ember button."
      why="The lifecycle stage is the single most important field on an account — it drives the team's read of customer health AND it shapes the vendor metrics (count by stage, conversion rates, churn signal). The append-only chain event means every transition is auditable: WHO moved this account to where, and WHEN."
      how="Click a different stage when the account's state has materially changed. The change writes immediately; there's no Save button (the discipline is that lifecycle changes are deliberate, not draft). For nuance the stage can't capture, use the Notes tab."
      principle="Lifecycle is operational truth. Treat the transition button like a chain event — because that's exactly what it is."
    >
    <div className="flex items-center gap-1.5 flex-wrap">
      {LIFECYCLE_OPTIONS.map((s) => (
        <button
          key={s}
          type="button"
          disabled={busy || s === current}
          onClick={() => void change(s)}
          className={`text-[10px] uppercase tracking-widest font-bold px-2 py-1 rounded border transition-colors ${
            s === current
              ? "border-ember-400 bg-ember-400/15 text-ember-300 cursor-default"
              : "border-default bg-surface text-secondary hover:text-primary hover:border-strong disabled:opacity-50"
          }`}
        >
          {LIFECYCLE_LABEL[s]}
        </button>
      ))}
    </div>
    </LearningHint>
  );
}

// ─────────── Overview tab ────────────────────────────────────

function OverviewTab({
  account,
  contactCount,
  noteCount,
  recentActivity,
  invoices,
  onChanged,
}: {
  account: CrmAccount;
  contactCount: number;
  noteCount: number;
  recentActivity: CrmActivityEvent[];
  invoices: CrmInvoice[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    industry: account.industry ?? "",
    sizeBracket: account.sizeBracket ?? "",
    region: account.region ?? "",
    primaryContactEmail: account.primaryContactEmail ?? "",
    healthScore: account.healthScore ?? "",
    healthReason: account.healthReason ?? "",
    sourceNote: account.sourceNote ?? "",
  });
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const save = async () => {
    setSaving(true);
    const res = await sendJson(`/api/admin/crm/accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        industry: form.industry || null,
        sizeBracket: form.sizeBracket || null,
        region: form.region || null,
        primaryContactEmail: form.primaryContactEmail || null,
        healthScore: form.healthScore === "" ? null : Number(form.healthScore),
        healthReason: form.healthReason || null,
        sourceNote: form.sourceNote || null,
      }),
    });
    setSaving(false);
    // §3.4: don't close the editor + claim saved if the write failed.
    if (!res.ok) {
      // No answer: the fields may have saved. The account is read again; the editor stays open with what was typed.
      if (res.unknown) onChanged();
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't save the account", res.unknown ? MAY_HAVE_GONE_THROUGH : "Please try again.");
      return;
    }
    setEditing(false);
    onChanged();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 glass-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-primary">Profile</h2>
          {!editing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-[11px] text-ember-300 hover:text-primary"
            >
              Edit
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-[11px] text-muted hover:text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save()}
                className="text-[11px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-2.5 py-0.5 rounded"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          )}
        </div>
        {editing ? (
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Industry">
              <input
                type="text"
                value={form.industry}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              />
            </FormField>
            <FormField label="Size bracket">
              <select
                value={form.sizeBracket}
                onChange={(e) =>
                  setForm({ ...form, sizeBracket: e.target.value })
                }
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              >
                <option value="">—</option>
                <option value="1-10">1–10</option>
                <option value="11-50">11–50</option>
                <option value="51-200">51–200</option>
                <option value="201-500">201–500</option>
                <option value="500+">500+</option>
              </select>
            </FormField>
            <FormField label="Region">
              <input
                type="text"
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              />
            </FormField>
            <FormField label="Primary contact email">
              <input
                type="email"
                autoComplete="email"
                value={form.primaryContactEmail}
                onChange={(e) =>
                  setForm({ ...form, primaryContactEmail: e.target.value })
                }
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              />
            </FormField>
            <FormField label="Health score (0–100)">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={form.healthScore}
                onChange={(e) =>
                  setForm({ ...form, healthScore: e.target.value })
                }
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              />
            </FormField>
            <FormField label="Health reason">
              <input
                type="text"
                value={form.healthReason}
                onChange={(e) =>
                  setForm({ ...form, healthReason: e.target.value })
                }
                className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
              />
            </FormField>
            <div className="col-span-2">
              <FormField label="Source note">
                <textarea
                  value={form.sourceNote}
                  onChange={(e) =>
                    setForm({ ...form, sourceNote: e.target.value })
                  }
                  rows={2}
                  className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none resize-y"
                />
              </FormField>
            </div>
          </div>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <ReadField label="Industry" value={account.industry} />
            <ReadField label="Size bracket" value={account.sizeBracket} />
            <ReadField label="Region" value={account.region} />
            <ReadField
              label="Primary contact email"
              value={account.primaryContactEmail}
            />
            <ReadField
              label="Health score"
              value={
                account.healthScore !== null
                  ? `${account.healthScore} / 100`
                  : null
              }
            />
            <ReadField label="Health reason" value={account.healthReason} />
            <ReadField label="Source" value={account.source} />
            <ReadField label="Source note" value={account.sourceNote} />
          </dl>
        )}
      </div>
      <div className="space-y-3">
        <div className="glass-card p-3">
          <h2 className="text-sm font-semibold text-primary mb-2">
            At a glance
          </h2>
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <Stat label="Contacts" value={contactCount} />
            <Stat label="Notes" value={noteCount} />
            <Stat label="Invoices" value={invoices.length} />
            <Stat
              label="Activity entries"
              value={recentActivity.length > 0 ? "many" : "0"}
            />
          </dl>
        </div>
        <div className="glass-card p-3">
          <h2 className="text-sm font-semibold text-primary mb-2">
            Recent activity
          </h2>
          <ul className="space-y-1.5">
            {recentActivity.length === 0 && (
              <li className="text-xs text-muted italic">No activity yet.</li>
            )}
            {recentActivity.map((e) => (
              <li
                key={e.id}
                className="text-[11px] text-secondary flex items-center justify-between gap-2"
              >
                <span>{ACTIVITY_LABEL[e.kind] ?? e.kind}</span>
                <span className="text-muted font-mono">
                  {new Date(e.createdAt).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest font-bold text-muted block mb-1">
        {label}
      </span>
      {children}
    </label>
  );
}

function ReadField({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest font-bold text-muted">
        {label}
      </dt>
      <dd className="text-secondary mt-0.5">{value ?? "—"}</dd>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest font-bold text-muted">
        {label}
      </dt>
      <dd className="text-sm text-primary font-semibold">{value}</dd>
    </div>
  );
}

// ─────────── Contacts tab ────────────────────────────────────

function ContactsTab({
  accountId,
  contacts,
  onChanged,
}: {
  accountId: string;
  contacts: CrmContact[];
  onChanged: () => Promise<boolean> | void;
}) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    role: "",
    isPrimary: false,
    isDecisionMaker: false,
  });
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  // A contact whose add got no answer (round 36): the details sent are kept, and while the form still holds them Add
  // waits, so one more press cannot add the contact twice. The page reads the account again; a new contact with this
  // name and email in it means it was added. A ref latch stops a double click before the re-render.
  // Once the account is read again without it (or cannot be read), Add turns into a deliberate "Add again anyway"
  // (supervisor round 37, broken 2). `read` is "pending" until that read comes back.
  const [unsure, setUnsure] = useState<{ key: string; name: string; email: string; before: number; read: "pending" | "absent" | "failed" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const savingRef = useRef(false);
  // The form as last rendered, read after the save's await to tell whether it still holds what was sent.
  const formRef = useRef(form);
  useEffect(() => {
    formRef.current = form;
  });
  const keyOf = (f: typeof form) => JSON.stringify([f.fullName.trim(), f.email.trim(), f.role.trim(), f.isPrimary, f.isDecisionMaker]);
  const sameContacts = (name: string, email: string) => contacts.filter((c) => c.fullName.trim() === name && (c.email ?? "").trim() === email).length;
  const held = unsure !== null && keyOf(form) === unsure.key;
  // A failed re-read keeps Add waiting, with Try again that reads in place (cross-exam round 39, D6).
  const addAnyway = held && unsure?.read === "absent";
  const EMPTY_CONTACT = { fullName: "", email: "", role: "", isPrimary: false, isDecisionMaker: false };
  if (unsure && sameContacts(unsure.name, unsure.email) > unsure.before) {
    const stillSent = keyOf(form) === unsure.key;
    setUnsure(null);
    setNotice("Added. The answer was lost on the way back, but the contact is in the list.");
    if (stillSent) {
      setForm(EMPTY_CONTACT);
      setAdding(false);
    }
  }

  // A contact found by the read has already cleared the hold during render; otherwise say what the read showed. Try
  // again after a failed read runs this again; the hold stays "failed" (Add off) while that read is out.
  const rereadContacts = async (sentKey: string) => {
    const read = await onChanged();
    setUnsure((u) => (u && u.key === sentKey && u.read !== "absent" ? { ...u, read: read === false ? "failed" : "absent" } : u));
  };

  const submit = async () => {
    if (!form.fullName.trim() || (held && !addAnyway) || savingRef.current) return;
    const sentKey = keyOf(form);
    const name = form.fullName.trim();
    const email = form.email.trim();
    const before = sameContacts(name, email);
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    const res = await sendJson(`/api/admin/crm/accounts/${accountId}/contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: name,
        email: email || null,
        role: form.role.trim() || null,
        isPrimary: form.isPrimary,
        isDecisionMaker: form.isDecisionMaker,
      }),
    });
    savingRef.current = false;
    setSaving(false);
    if (!res.ok) {
      // No answer: the contact may have been added. The account is read again so the person can see it; the form stays
      // filled in case it was not, and Add waits until the details change.
      if (res.unknown) {
        setUnsure({ key: sentKey, name, email, before, read: "pending" });
        await rereadContacts(sentKey);
        return;
      }
      setUnsure(null);
      toast.error("Couldn't add the contact", "Please try again.");
      return;
    }
    setUnsure(null);
    // Only a form still holding the contact sent is emptied and closed: details typed while it saved stay.
    if (keyOf(formRef.current) === sentKey) {
      setAdding(false);
      setForm(EMPTY_CONTACT);
    }
    onChanged();
  };

  const remove = async (id: string) => {
    if (!(await confirm({ title: "Remove this contact?", confirmLabel: "Remove" }))) return;
    const res = await sendJson(`/api/admin/crm/contacts/${id}`, { method: "DELETE" });
    if (!res.ok) {
      // No answer: the contact may be gone. The list is read again to show it.
      if (res.unknown) onChanged();
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't remove the contact", res.unknown ? MAY_HAVE_GONE_THROUGH : "Please try again.");
      return;
    }
    onChanged();
  };

  return (
    <div className="glass-card p-4 space-y-3">
      {confirmDialog}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-primary">
          Contacts ({contacts.length})
        </h2>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-ember-300 hover:text-primary"
          >
            <Plus className="w-3 h-3" aria-hidden /> Add contact
          </button>
        )}
      </div>
      {notice && <p role="status" className="text-[11px] text-secondary">{notice}</p>}
      {adding && (
        <div className="border border-default rounded-md p-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Full name"
              type="text"
              placeholder="Full name"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            />
            <input aria-label="Email"
              type="email"
              autoComplete="email"
              placeholder="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            />
            <input aria-label="Role"
              type="text"
              placeholder="Role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            />
            <div className="flex items-center gap-3 text-[11px] text-secondary">
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={form.isPrimary}
                  onChange={(e) =>
                    setForm({ ...form, isPrimary: e.target.checked })
                  }
                  className="accent-ember-400"
                />
                Primary
              </label>
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={form.isDecisionMaker}
                  onChange={(e) =>
                    setForm({ ...form, isDecisionMaker: e.target.checked })
                  }
                  className="accent-ember-400"
                />
                Decision-maker
              </label>
            </div>
          </div>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="text-[11px] text-muted hover:text-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || (held && !addAnyway) || !form.fullName.trim()}
              onClick={() => void submit()}
              className="text-[11px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-40 px-2.5 py-0.5 rounded"
            >
              {saving ? "Saving…" : addAnyway ? "Add again anyway" : "Add"}
            </button>
          </div>
          {held && unsure && unsure.read === "failed" && (
            <LoadFailedLine onRetry={() => rereadContacts(unsure.key)} className="text-[11px] text-amber-700 dark:text-amber-300">
              The server did not answer, so this contact may have been added, and the contacts could not be read again. Add waits, because pressing it again would add the contact twice if it went.
            </LoadFailedLine>
          )}
          {held && unsure && unsure.read !== "failed" && (
            <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
              {unsure.read === "pending"
                ? "The server did not answer, so this contact may have been added. Reading the contacts again…"
                : "The server did not answer, and this contact is not in the list read again, so it was probably not added. Press Add again anyway to add it."}
            </p>
          )}
        </div>
      )}
      {contacts.length === 0 ? (
        <p className="text-xs text-muted italic">No contacts yet.</p>
      ) : (
        <ul className="divide-y divide-default">
          {contacts.map((c) => (
            <li
              key={c.id}
              className="py-2 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm text-primary font-semibold">
                  {c.fullName}
                  {c.isPrimary && (
                    <span className="ml-2 text-[10px] uppercase tracking-widest text-ember-300">
                      primary
                    </span>
                  )}
                  {c.isDecisionMaker && (
                    <span className="ml-2 text-[10px] uppercase tracking-widest text-violet-300">
                      decision-maker
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-secondary">
                  {c.role ?? "—"} · {c.email ?? "no email"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void remove(c.id)}
                className="text-muted hover:text-ember-300 p-1"
                aria-label="Remove contact"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─────────── Subscription tab ────────────────────────────────

function SubscriptionTab({
  accountId,
  subscription,
  invoices,
  onChanged,
}: {
  accountId: string;
  subscription: CrmSubscription | null;
  invoices: CrmInvoice[];
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [plan, setPlan] = useState<CrmSubscription["plan"]>(
    subscription?.plan ?? "pilot"
  );
  const [status, setStatus] = useState<CrmSubscription["status"]>(
    subscription?.status ?? "control_month"
  );
  const [seatCount, setSeatCount] = useState<number>(
    subscription?.seatCount ?? 0
  );
  const [mrr, setMrr] = useState<number>(
    Math.floor((subscription?.monthlyRecurringRevenueCents ?? 0) / 100)
  );
  const [stubAmount, setStubAmount] = useState<string>("0");
  const toast = useToast();
  // A stub invoice whose request got no answer (round 36). The route has no duplicate guard, so a second press is a
  // second money record: the page reads the account again, a new invoice for this amount and period means it was made,
  // and otherwise Generate turns into a deliberate "Generate again anyway" while the amount is unchanged.
  const [unsureStub, setUnsureStub] = useState<{ cents: number; periodStart: string; before: number } | null>(null);
  const [stubNotice, setStubNotice] = useState<string | null>(null);
  const stubRef = useRef(false);
  const stubCents = () => {
    const a = parseFloat(stubAmount);
    return Number.isFinite(a) ? Math.floor(a * 100) : null;
  };
  const sameInvoices = (cents: number, periodStart: string) =>
    invoices.filter((inv) => inv.amountCents === cents && Date.parse(inv.periodStart) === Date.parse(periodStart)).length;
  const stubHeld = unsureStub !== null && stubCents() === unsureStub.cents;
  if (unsureStub && sameInvoices(unsureStub.cents, unsureStub.periodStart) > unsureStub.before) {
    const stillSent = stubCents() === unsureStub.cents;
    setUnsureStub(null);
    setStubNotice("Generated. The answer was lost on the way back, but the invoice is in the list.");
    if (stillSent) setStubAmount("0");
  }

  const save = async () => {
    setSaving(true);
    const res = await sendJson(`/api/admin/crm/accounts/${accountId}/subscription`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        plan,
        status,
        seatCount,
        monthlyRecurringRevenueCents: Math.max(0, Math.floor(mrr * 100)),
      }),
    });
    setSaving(false);
    // §3.4: MRR/plan/seats are the vendor's revenue truth — a silent failed save
    // would corrupt the metrics the vendor reads. Surface it.
    if (!res.ok) {
      // No answer: the subscription may have saved. It is read again so the figures shown are what holds.
      if (res.unknown) onChanged();
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't save the subscription", res.unknown ? MAY_HAVE_GONE_THROUGH : "Please try again.");
      return;
    }
    if (res.j?.aiGuidanceOpened === false) {
      toast.warn("Saved, but AI features weren't switched on", "Set it to active again in a moment to retry.");
    }
    onChanged();
  };

  const generateStub = async () => {
    const amount = parseFloat(stubAmount);
    // An empty or non-numeric amount was sent as null (NaN) and refused, under "Please try again" — which never works.
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Couldn't generate the invoice", "Enter an amount of 0 or more.");
      return;
    }
    if (stubRef.current) return;
    const cents = Math.floor(amount * 100);
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const before = sameInvoices(cents, start.toISOString());
    const sentAmount = stubAmount;
    stubRef.current = true;
    setSaving(true);
    setStubNotice(null);
    const res = await sendJson(`/api/admin/crm/accounts/${accountId}/subscription`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountCents: cents,
        periodStart: start.toISOString(),
        periodEnd: end.toISOString(),
      }),
    });
    stubRef.current = false;
    setSaving(false);
    if (!res.ok) {
      const why = typeof (res.j as { error?: unknown }).error === "string" ? String((res.j as { error: string }).error) : "Please try again.";
      // No answer: the invoice may have been made, and the route has no duplicate guard, so a second press is a second
      // invoice (a money record). The invoices are read again so the person can see it first (supervisor B2).
      if (res.unknown) {
        setUnsureStub({ cents, periodStart: start.toISOString(), before });
        onChanged();
        return;
      }
      toast.error("Couldn't generate the invoice", why);
      return;
    }
    setUnsureStub(null);
    // An amount typed while it was made stays.
    setStubAmount((a) => (a === sentAmount ? "0" : a));
    onChanged();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="glass-card p-4 space-y-3">
        <h2 className="text-sm font-semibold text-primary">Plan + state</h2>
        <p className="text-[11px] text-muted italic">
          Per §3.4 — collection is off. Status changes are bookkeeping only
          until live billing is turned on.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Plan">
            <select
              value={plan}
              onChange={(e) =>
                setPlan(e.target.value as CrmSubscription["plan"])
              }
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            >
              {(
                [
                  "pilot",
                  "team_small",
                  "team_medium",
                  "team_large",
                  "enterprise",
                ] as const
              ).map((p) => (
                <option key={p} value={p}>
                  {PLAN_LABEL[p]}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Status">
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as CrmSubscription["status"])
              }
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            >
              {(
                [
                  "inactive",
                  "trialing",
                  "control_month",
                  "active",
                  "paused",
                  "past_due",
                  "cancelled",
                ] as const
              ).map((s) => (
                <option key={s} value={s}>
                  {SUBSCRIPTION_LABEL[s]}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Seat count">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={seatCount}
              onChange={(e) =>
                setSeatCount(Math.max(0, parseInt(e.target.value, 10) || 0))
              }
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            />
          </FormField>
          <FormField label="MRR (USD)">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={mrr}
              onChange={(e) =>
                setMrr(Math.max(0, parseInt(e.target.value, 10) || 0))
              }
              className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none"
            />
          </FormField>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="text-[11px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-50 px-2.5 py-1 rounded"
          >
            {saving ? "Saving…" : "Save subscription"}
          </button>
        </div>
      </div>
      <div className="glass-card p-4 space-y-3">
        <h2 className="text-sm font-semibold text-primary">Invoices</h2>
        <p className="text-[11px] text-muted italic">
          Stub invoices generated for bookkeeping. Status =
          &quot;not_collecting&quot; until live billing.
        </p>
        <div className="border border-default rounded-md p-2 flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Generate stub (USD)
          </span>
          <input aria-label="Stub invoice amount (USD)"
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            value={stubAmount}
            onChange={(e) => setStubAmount(e.target.value)}
            className="flex-1 bg-base border border-default focus:border-strong rounded-md px-2 py-1 text-xs text-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void generateStub()}
            disabled={saving}
            className="text-[11px] font-semibold text-ember-300 hover:text-primary disabled:opacity-50"
          >
            {stubHeld ? "Generate again anyway" : "Generate"}
          </button>
        </div>
        {stubHeld && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            The server did not answer, so this invoice may have been made. Check the invoices below first: generating again makes a second one.
          </p>
        )}
        {stubNotice && <p role="status" className="text-[11px] text-secondary">{stubNotice}</p>}
        {invoices.length === 0 ? (
          <p className="text-xs text-muted italic">No invoices yet.</p>
        ) : (
          <ul className="divide-y divide-default">
            {invoices.map((inv) => (
              <li
                key={inv.id}
                className="py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="text-primary font-mono">
                    {inv.invoiceNumber}
                  </p>
                  <p className="text-muted font-mono text-[10px]">
                    {billingPeriodLabel(inv.periodStart, inv.periodEnd)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-primary font-semibold">
                    ${(inv.amountCents / 100).toFixed(2)}
                  </p>
                  <p className="text-[10px] text-muted uppercase tracking-widest">
                    {inv.status}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ─────────── Activity tab ────────────────────────────────────

function ActivityTab({ activity }: { activity: CrmActivityEvent[] }) {
  return (
    <div className="glass-card p-4">
      <h2 className="text-sm font-semibold text-primary mb-3">
        Activity ({activity.length})
      </h2>
      {activity.length === 0 ? (
        <p className="text-xs text-muted italic">No activity yet.</p>
      ) : (
        <ul className="space-y-2">
          {activity.map((e) => (
            <li
              key={e.id}
              className="border border-default rounded-md p-2.5 text-xs"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-primary font-semibold">
                  {ACTIVITY_LABEL[e.kind] ?? e.kind}
                </span>
                <span className="text-muted font-mono text-[10px]">
                  {new Date(e.createdAt).toLocaleString()}
                </span>
              </div>
              {Object.keys(e.payload).length > 0 && (
                <pre className="text-[10px] text-secondary font-mono whitespace-pre-wrap overflow-x-auto">
                  {JSON.stringify(e.payload, null, 2)}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─────────── Notes tab ───────────────────────────────────────

function NotesTab({
  accountId,
  notes,
  onChanged,
}: {
  accountId: string;
  notes: CrmNote[];
  onChanged: () => Promise<boolean> | void;
}) {
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  // A note whose save got no answer (round 36): while the box holds the words sent (and the pin), Add note waits until
  // the account is read again; one more note with these words means it was saved. A read that does not show it turns
  // Add note into "Add note again anyway", which sends the same note; a read that failed keeps it waiting behind Try
  // again (sweep 2026-12-25: the only way out was to change the words). `read` is "pending" until that read is back.
  const [unsure, setUnsure] = useState<{ body: string; pinned: boolean; before: number; read: "pending" | "absent" | "failed" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const savingRef = useRef(false);
  const sameNotes = (text: string) => notes.filter((n) => n.body.trim() === text).length;
  // The box as last rendered, read after the save's await to tell whether it still holds the note sent.
  const bodyRef = useRef(body);
  useEffect(() => {
    bodyRef.current = body;
  });
  const held = unsure !== null && body.trim() === unsure.body && pinned === unsure.pinned;
  const addAnyway = held && unsure?.read === "absent";
  if (unsure && sameNotes(unsure.body) > unsure.before) {
    const stillSent = body.trim() === unsure.body;
    setUnsure(null);
    setNotice("Saved. The answer was lost on the way back, but the note is in the list.");
    if (stillSent) {
      setBody("");
      setPinned(false);
    }
  }

  // A note found by the read has already cleared the hold during render; otherwise say what the read showed. Try again
  // after a failed read runs this again.
  const rereadNotes = async (text: string) => {
    const read = await onChanged();
    setUnsure((u) => (u && u.body === text && u.read !== "absent" ? { ...u, read: read === false ? "failed" : "absent" } : u));
  };

  const submit = async () => {
    const text = body.trim();
    if (!text || (held && !addAnyway) || savingRef.current) return;
    const before = sameNotes(text);
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    const res = await sendJson(`/api/admin/crm/accounts/${accountId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text, pinned }),
    });
    savingRef.current = false;
    setSaving(false);
    if (!res.ok) {
      // No answer: the note may have saved. The notes are read again so the person can see it before posting it twice;
      // the box keeps the text in case it did not.
      if (res.unknown) {
        setUnsure({ body: text, pinned, before, read: "pending" });
        await rereadNotes(text);
        return;
      }
      toast.error("Couldn't save the note", "Please try again.");
      return;
    }
    setUnsure(null);
    // Only a box still holding the note sent is cleared, with its pin: words typed while it saved stay.
    if (bodyRef.current.trim() === text) {
      setBody("");
      setPinned(false);
    }
    onChanged();
  };

  return (
    <div className="glass-card p-4 space-y-3">
      <h2 className="text-sm font-semibold text-primary">
        Notes ({notes.length})
      </h2>
      <div className="border border-default rounded-md p-2 space-y-2">
        <textarea aria-label="Internal note about this account"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Internal note about this account…"
          rows={2}
          className="w-full bg-base border border-default focus:border-strong rounded-md px-2 py-1.5 text-xs text-primary focus:outline-none resize-y"
        />
        <div className="flex items-center justify-between">
          <label className="inline-flex items-center gap-1 text-[11px] text-secondary">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="accent-ember-400"
            />
            Pin to top
          </label>
          <button
            type="button"
            disabled={!body.trim() || saving || (held && !addAnyway)}
            onClick={() => void submit()}
            className="text-[11px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-40 px-2.5 py-0.5 rounded"
          >
            {saving ? "Saving…" : addAnyway ? "Add note again anyway" : "Add note"}
          </button>
        </div>
        {held && unsure && unsure.read === "failed" && (
          <LoadFailedLine onRetry={() => rereadNotes(unsure.body)} className="text-[11px] text-amber-700 dark:text-amber-300">
            The server did not answer, so this note may have been saved, and the notes could not be read again. Add note waits, because pressing it again would post the note twice if it went.
          </LoadFailedLine>
        )}
        {held && unsure && unsure.read !== "failed" && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            {unsure.read === "pending"
              ? "The server did not answer, so this note may have been saved. Reading the notes again…"
              : "The server did not answer, and this note is not in the notes read again, so it was probably not saved. Press Add note again anyway to add it."}
          </p>
        )}
        {notice && <p role="status" className="text-[11px] text-secondary">{notice}</p>}
      </div>
      {notes.length === 0 ? (
        <p className="text-xs text-muted italic">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li
              key={n.id}
              className={`border rounded-md p-2.5 ${n.pinned ? "border-ember-400/40 bg-ember-400/[0.04]" : "border-default"}`}
            >
              <div className="flex items-center justify-between text-[10px] text-muted mb-1">
                <span className="font-mono">
                  {new Date(n.createdAt).toLocaleString()}
                </span>
                {n.pinned && (
                  <span className="inline-flex items-center gap-1 text-ember-300">
                    <Pin className="w-3 h-3" aria-hidden /> Pinned
                  </span>
                )}
              </div>
              <p className="text-xs text-primary leading-relaxed whitespace-pre-wrap">
                {n.body}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
