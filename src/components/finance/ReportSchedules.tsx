"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Pause, Play, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { useCompanyDayField } from "@/lib/finance/useCompanyDay";

/**
 * Scheduled delivery of a saved report (0172). The route, the nightly job (deliver-cron) and the database rules were
 * built, but nothing on screen called the route, so no one could ever schedule a report (audit 2026-12-15).
 *
 * The recipient is picked from the company's members who hold a finance role, never typed as an address: the route
 * takes a member id only, and the database refuses anyone without finance access (the header of the route says why).
 * Delivery is a notification on the recipient's device that opens this page, with no figures in it. A delivery that
 * cannot be made (no notifications turned on, or finance access since removed) is listed below in words.
 */

type SavedReport = { id: string; name: string };
type Schedule = { id: string; report_id: string; recipient_id: string; cadence: Cadence; next_run_on: string; is_active: boolean };
type Failure = { schedule_id: string; report_name: string; recipient_id: string; ran_at: string; status: string; detail: string | null };
type Cadence = "weekly" | "monthly" | "quarterly";
type Member = { id: string; full_name: string | null; status?: string };
type Role = { user_id: string; role: string };

const CADENCE_LABEL: Record<Cadence, string> = { weekly: "Every week", monthly: "Every month", quarterly: "Every quarter" };

/** The members who may receive a report: active ones holding a finance role, named from the team list. */
export function scheduleRecipients(roles: readonly Role[], members: readonly Member[]): Member[] {
  const holders = new Set(roles.map((r) => r.user_id));
  // A removed member can still hold a finance role row; the send-time check would skip them, so they are not offered.
  return members.filter((m) => holders.has(m.id) && (m.status === undefined || m.status === "active")).sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
}

function failureText(f: Failure): string {
  if (f.status === "skipped_no_access") return "Not sent: they no longer have finance access.";
  if (f.detail && /push subscription/i.test(f.detail)) return "Not sent: notifications are not turned on for them.";
  return "Not sent: the notification could not be delivered.";
}

// reportsLoaded: whether the saved reports were read. Until they are, "Save a report above first" would claim there are
// none (cross-examination 2026-12-24), so that line waits for the read.
export default function ReportSchedules({ reports, reportsLoaded = true }: { reports: SavedReport[]; reportsLoaded?: boolean }) {
  const toast = useToast();
  const latch = useBusyLatch();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [failures, setFailures] = useState<Failure[] | null>([]);
  const [recipients, setRecipients] = useState<Member[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  // A failed member or role read must not read as "no one has finance access".
  const [membersFailed, setMembersFailed] = useState(false);

  const [reportId, setReportId] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [cadence, setCadence] = useState<Cadence>("monthly");
  const [firstOn, setFirstOn] = useCompanyDayField();

  const load = useCallback(async () => {
    const [s, r, t] = await Promise.all([
      sendJson("/api/finance/reports/schedules"),
      sendJson("/api/finance/roles"),
      sendJson("/api/team"),
    ]);
    if (!s.ok || !Array.isArray(s.j.schedules)) {
      setLoadError(s.j.error ?? "Could not load the schedules.");
      return;
    }
    setLoadError(null);
    setSchedules(s.j.schedules);
    setFailures(Array.isArray(s.j.failures) ? s.j.failures : null);
    const members: Member[] = t.ok && Array.isArray(t.j.members) ? t.j.members : [];
    const roles: Role[] = r.ok && Array.isArray(r.j.roles) ? r.j.roles : [];
    setMembersFailed(!(t.ok && Array.isArray(t.j.members)) || !(r.ok && Array.isArray(r.j.roles)));
    setNames(new Map(members.map((m) => [m.id, m.full_name ?? `${m.id.slice(0, 8)}…`])));
    setRecipients(scheduleRecipients(roles, members));
  }, []);

  useEffect(() => {
    void load();
  }, [load, reports]);

  const nameOf = (id: string) => names.get(id) ?? `${id.slice(0, 8)}…`;
  const reportName = (id: string) => reports.find((r) => r.id === id)?.name ?? "A deleted report";

  async function post(body: Record<string, unknown>, ok: string): Promise<boolean> {
    const res = await sendJson("/api/finance/reports/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.unknown) void load();
      toast.error(res.j.error ?? "That didn't work.");
      return false;
    }
    toast.success(ok);
    void load();
    return true;
  }

  async function schedule() {
    if (!reportId || !recipientId) {
      toast.error("Pick a report and who receives it.");
      return;
    }
    if (!firstOn) {
      toast.error("Pick the date of the first send.");
      return;
    }
    const added = await post({ action: "schedule", reportId, recipientId, cadence, nextRunOn: firstOn }, "Report scheduled");
    if (added) setRecipientId("");
  }

  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <BellRing size={16} /> Send on a schedule
      </h2>
      <p className="mt-1 text-xs text-neutral-500">
        The recipient gets a notification on their device when the report is due. It carries no figures; it opens
        this page, where the report is worked out fresh. Only members with finance access can receive one.
      </p>

      {loadError && (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {loadError}
        </div>
      )}

      {!reportsLoaded ? null : reports.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">Save a report above first, then schedule it here.</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="text-xs text-neutral-600">
            Report
            <select aria-label="Report to send" value={reportId} onChange={(e) => setReportId(e.target.value)}
              className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">Pick a report</option>
              {reports.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label className="text-xs text-neutral-600">
            To
            <select aria-label="Recipient" value={recipientId} onChange={(e) => setRecipientId(e.target.value)}
              className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm">
              <option value="">{membersFailed ? "Could not load the members" : recipients.length ? "Pick a member" : "No member has finance access"}</option>
              {recipients.map((m) => <option key={m.id} value={m.id}>{m.full_name ?? `${m.id.slice(0, 8)}…`}</option>)}
            </select>
          </label>
          <label className="text-xs text-neutral-600">
            How often
            <select aria-label="How often" value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)}
              className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm">
              {(Object.keys(CADENCE_LABEL) as Cadence[]).map((c) => <option key={c} value={c}>{CADENCE_LABEL[c]}</option>)}
            </select>
          </label>
          <label className="text-xs text-neutral-600">
            First send
            <input type="date" aria-label="First send" value={firstOn} onChange={(e) => setFirstOn(e.target.value)}
              className="mt-1 block rounded-md border border-neutral-300 px-2 py-1.5 text-sm" />
          </label>
          <button onClick={() => void latch.run(schedule)} disabled={latch.busy}
            className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">
            Schedule
          </button>
        </div>
      )}

      {schedules.length > 0 && (
        <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500">
              <th className="py-1 font-normal">Report</th>
              <th className="py-1 font-normal">To</th>
              <th className="py-1 font-normal">How often</th>
              <th className="py-1 font-normal">Next send</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {schedules.map((s) => (
              <tr key={s.id} className="border-t border-neutral-100">
                <td className="py-1.5">{reportName(s.report_id)}</td>
                <td className="py-1.5">{nameOf(s.recipient_id)}</td>
                <td className="py-1.5">{CADENCE_LABEL[s.cadence] ?? s.cadence}</td>
                <td className="py-1.5 tabular-nums">{s.is_active ? s.next_run_on : "Paused"}</td>
                <td className="py-1.5 text-right whitespace-nowrap">
                  <button
                    onClick={() => void latch.run(() => post({ action: "pause", id: s.id, active: !s.is_active }, s.is_active ? "Schedule paused" : "Schedule resumed"))}
                    disabled={latch.busy}
                    aria-label={`${s.is_active ? "Pause" : "Resume"} ${reportName(s.report_id)} to ${nameOf(s.recipient_id)}`}
                    className="mr-2 text-neutral-500 hover:text-neutral-900 disabled:opacity-40">
                    {s.is_active ? <Pause size={13} /> : <Play size={13} />}
                  </button>
                  <button
                    onClick={() => void latch.run(() => post({ action: "delete", id: s.id }, "Schedule removed"))}
                    disabled={latch.busy}
                    aria-label={`Remove ${reportName(s.report_id)} to ${nameOf(s.recipient_id)}`}
                    className="text-muted hover:text-red-600 disabled:opacity-40">
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      {failures === null && (
        <p role="alert" className="mt-3 text-sm text-red-800">Could not load the deliveries that failed, so some may be missing here.</p>
      )}
      {failures && failures.length > 0 && (
        <div className="mt-4">
          <div className="text-xs uppercase tracking-wide text-neutral-500">Not delivered</div>
          <ul className="mt-1 space-y-1 text-sm">
            {failures.map((f, i) => (
              <li key={`${f.schedule_id}-${f.ran_at}-${i}`} className="text-neutral-700">
                <span className="font-medium">{f.report_name}</span> to {nameOf(f.recipient_id)},{" "}
                {new Date(f.ran_at).toLocaleDateString()}: {failureText(f)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
