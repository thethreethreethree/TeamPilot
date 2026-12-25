"use client";

import { sendJson } from "@/lib/http/fetchJson";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { errorText } from "@/lib/http/errorText";
import { wholeDollars } from "@/lib/format/wholeDollars";

/**
 * Which prospect a phone/video call belongs to, on EVERY remote call page (2026-11-23). The call's rep adds it to one of
 * their open prospects or to a new one named from the call; anyone else sees where it is. Linking is what fills a
 * prospect's last call, its call summaries in Ask Coach, its sentiment and its calendar entries — and production had
 * no linked calls, because this control existed only in Macro Mode and could only create a new prospect.
 */
type Res = { remote: boolean; live?: boolean; isOwner?: boolean; label?: string | null; prospect?: { id: string; name: string | null; status: string; stage?: string | null; amount?: number | null; closeDate?: string | null } | null; options?: Array<{ id: string; name: string; organization: string | null }>; suggested?: { id: string; why: Array<"name" | "next_call"> } | null };

const money = wholeDollars;

/** Why a deal is suggested, in the rep's words (C-PLAT-17). */
const WHY: Record<"name" | "next_call", string> = { name: "the call's name matches the deal", next_call: "the deal's next call was booked for this day" };

export function CallPipelineLink({ sessionId, onLinked }: { sessionId: string; onLinked?: () => void }) {
  const [res, setRes] = useState<Res | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Resolves to what was read, or null when the read failed, so a write with no answer can tell whether it landed.
  const load = useCallback(async (): Promise<Res | null> => {
    setFailed(false);
    try {
      // tz: the rep's day, for "the deal's next call was booked for this day" (C-PLAT-17).
      const r = await fetch(`/api/coach/remote/${sessionId}/pipeline-link?tz=${new Date().getTimezoneOffset()}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Res;
      setRes(j);
      // A suggestion is pre-selected, never added: the rep still presses Add (§3.3).
      setChoice(j.suggested && j.options?.some((o) => o.id === j.suggested!.id) ? j.suggested.id : j.options?.[0] ? "" : "new");
      return j;
    } catch {
      setFailed(true);
      return null;
    }
  }, [sessionId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed) return <LoadFailedLine onRetry={() => void load()} className="rounded-lg border border-default px-3 py-2 text-xs text-muted">Couldn&apos;t check which prospect this call belongs to.</LoadFailedLine>;
  if (!res || !res.remote || res.live) return null;
  if (res.prospect) {
    return (
      <Link href={`/dashboard/remote-sales/pipeline?p=${res.prospect.id}`} className="flex items-center justify-between rounded-lg border border-default bg-base/40 px-3 py-2 text-xs hover:border-brand">
        <span className="text-primary">
          In the pipeline: <b>{res.prospect.name ?? "Unnamed prospect"}</b>
        </span>
        {/* C-CI-14: where the deal stands — stage (or how it closed), amount and close date. */}
        <span className="text-right text-muted">
          {[
            res.prospect.status === "won" ? "Closed won" : res.prospect.status === "lost" ? "Closed lost" : res.prospect.stage ?? "Open",
            typeof res.prospect.amount === "number" ? money(res.prospect.amount) : null,
            res.prospect.status === "open" && res.prospect.closeDate ? `closes ${res.prospect.closeDate.slice(0, 10)}` : null,
          ].filter(Boolean).join(" · ")}
        </span>
      </Link>
    );
  }
  if (!res.isOwner) return <p className="rounded-lg border border-dashed border-default px-3 py-2 text-xs text-secondary">This call isn&apos;t in its rep&apos;s pipeline yet — the rep adds it from their side.</p>;

  const add = async () => {
    setBusy(true);
    setErr(null);
    try {
      const existing = choice && choice !== "new";
      const r = existing
        ? await sendJson(`/api/coach/remote/prospects/${choice}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link", sessionId }) })
        : await sendJson("/api/coach/remote/prospects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: (res.label ?? "New prospect").slice(0, 120), sessionId }) });
      // No answer: a new prospect may have been made, and pressing Add again made a second one (cross-exam round 30
      // sweep). Read the link again: if it landed, the panel shows the prospect; only a read showing no link says try.
      if (r.unknown) {
        const fresh = await load();
        if (fresh && !fresh.prospect) setErr("The server did not answer, and the call is not in your pipeline yet. Try again.");
        if (fresh?.prospect) onLinked?.();
        return;
      }
      if (!r.ok) throw new Error((r.j as { error?: string }).error ?? "Couldn't add the call to your pipeline.");
      await load();
      // Views that read the prospect elsewhere (Macro Mode's next-call date) refresh too.
      onLinked?.();
    } catch (e) {
      setErr(errorText(e, "Couldn't add the call to your pipeline."));
    } finally {
      setBusy(false);
    }
  };
  const options = res.options ?? [];
  const suggestion = res.suggested && options.some((o) => o.id === res.suggested!.id) ? res.suggested : null;
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-default px-3 py-2 text-xs">
      <p className="text-secondary">Which prospect was this call with? Adding it fills the prospect&apos;s last call, summary and sentiment.</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={choice} onChange={(e) => setChoice(e.currentTarget.value)} aria-label="Prospect for this call" className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary">
          {options.length > 0 && <option value="">Choose a prospect…</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.organization ? ` (${o.organization})` : ""}
            </option>
          ))}
          <option value="new">New prospect: {res.label ?? "New prospect"}</option>
        </select>
        <button type="button" onClick={() => void add()} disabled={busy || !choice} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary hover:border-brand disabled:opacity-50">
          <Plus className="h-3.5 w-3.5" aria-hidden /> {busy ? "Adding…" : "Add to pipeline"}
        </button>
      </div>
      {suggestion && choice === suggestion.id && (
        <p className="text-muted">Suggested: {suggestion.why.map((w) => WHY[w]).join(" and ")}. Check it, then add.</p>
      )}
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
