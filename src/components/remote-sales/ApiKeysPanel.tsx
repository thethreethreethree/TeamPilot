"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Copy, KeyRound } from "lucide-react";
import { API_REFERENCE, API_RULES } from "@/lib/api/apiReference";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { madeSincePress } from "@/lib/http/madeSincePress";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Protection → API keys (Engage plan E3, 0378; Gong M31). Company admins make read-only keys for outside tools (and, with
 * "MCP", for AI assistants). A key is shown once; only its hash is kept. Each row says its use in the last 24 hours.
 */
type UsageLine = { keyId: string; route: string; requests: number; errors: number; limited: number };
type Key = { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; revokedAt: string | null; requests24h: number; lastUsedAt: string | null; allowedIps?: string[] | null; makerLeft?: boolean };

// The page's origin, for the MCP address. The server has none, so its render and the browser's first (hydrating) render
// both use "", and the browser then fills it in; reading window during render made the two differ (supervisor round 38).
const noSubscribe = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => "";

export function ApiKeysPanel() {
  const origin = useSyncExternalStore(noSubscribe, browserOrigin, serverOrigin);
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "hidden" | "failed">("loading");
  const [name, setName] = useState("");
  const [mcp, setMcp] = useState(false);
  // Engage plan E6 (0387): a key that can also upload calls for the company's reps.
  const [upload, setUpload] = useState(false);
  // Engage plan E25 (0433): a key that can also put people into company flows and take them out.
  const [flows, setFlows] = useState(false);
  // Engage plan E26 (0435): a key that can also book a deal's next call.
  const [meetings, setMeetings] = useState(false);
  // Engage plan E28 (0438): a key that can also log emails, messages and meetings from another tool on a deal.
  const [activities, setActivities] = useState(false);
  // Engage plan E15 (0393): trusted addresses, set when the key is made; empty = anywhere.
  const [ips, setIps] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Revoking can't be undone and stops an outside tool at once, so it asks first.
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  // Engage plan E7 (Gong F31.9): the last 7 days by key and route. Loaded with the keys; a failure says so on its own line.
  const [usage, setUsage] = useState<{ lines: UsageLine[]; partial: boolean } | "failed" | null>(null);
  const load = useCallback(async (): Promise<Key[] | null> => {
    void fetch("/api/coach/remote/settings/api-keys/usage", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 403) return;
        const j = r.ok ? ((await r.json()) as { lines?: unknown; partial?: unknown }) : null;
        setUsage(j && Array.isArray(j.lines) ? { lines: j.lines as UsageLine[], partial: j.partial === true } : "failed");
      })
      .catch(() => setUsage("failed"));
    try {
      const r = await fetch("/api/coach/remote/settings/api-keys", { cache: "no-store" });
      if (r.status === 403) { setState("hidden"); return null; }
      if (!r.ok) { setState("failed"); return null; }
      const list = ((await r.json()) as { keys: Key[] }).keys;
      setKeys(list);
      setState("ok");
      return Array.isArray(list) ? list : null;
    } catch {
      setState("failed");
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // One write at a time (audit 2026-12-15): a double click on Make a key made two keys and showed only the second.
  const { busy, run } = useBusyLatch();
  // A key whose making got no answer and is not in the list read again: while the form holds what was sent, the button
  // reads "Make a key again anyway" when the keys were read and do not show it, and waits with Try again when they could
  // not be read, so one press cannot make it twice by accident and the same key can still be made (supervisor round 39,
  // broken 2: the only way out was to change the name). `before`: keys with this name listed before the press, or null
  // when the keys had never loaded, so an older key with the same name is never taken for this one (cross-exam round 39,
  // D1). `read`: "absent" (read, not there), "unclear" (read, a key by this name is there but nothing to compare it with),
  // "failed". "older": the keys from before never loaded, and the key by this name was made before the press, so it is an
  // earlier one (its creation time decides it, sweep 2026-12-25). `pressedAt`: this browser's time of the press.
  type Sent = { name: string; ips: string; mcp: boolean; upload: boolean; flows: boolean; meetings: boolean; activities: boolean };
  const [unsure, setUnsure] = useState<{ sent: Sent; read: "absent" | "unclear" | "older" | "failed"; before: number | null; pressedAt: number } | null>(null);
  const held =
    unsure !== null &&
    name.trim() === unsure.sent.name &&
    ips.trim() === unsure.sent.ips &&
    mcp === unsure.sent.mcp &&
    upload === unsure.sent.upload &&
    flows === unsure.sent.flows &&
    meetings === unsure.sent.meetings &&
    activities === unsure.sent.activities;
  // Only boxes still holding what was sent are cleared; a revoke leaves the form alone (sweep 2026-12-25).
  const clearSent = (sent: Sent) => {
    setUnsure(null);
    setName((v) => (v.trim() === sent.name ? "" : v));
    setIps((v) => (v.trim() === sent.ips ? "" : v));
    setMcp((v) => (v === sent.mcp ? false : v));
    setUpload((v) => (v === sent.upload ? false : v));
  };
  const post = (body: Record<string, unknown>, sent?: Sent) => run(() => postNow(body, sent));
  const postNow = async (body: Record<string, unknown>, sent?: Sent) => {
    setMsg(null);
    const before = sent && keys !== null ? keys.filter((k) => k.name === sent.name).length : null;
    const pressedAt = Date.now();
    const r = await sendJson("/api/coach/remote/settings/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = r.j as { error?: string; key?: string };
    if (!r.ok) {
      if (r.unknown && sent) return settleMake(sent, before, pressedAt);
      if (r.unknown) await load();
      return setMsg(j.error ?? "Couldn't save that.");
    }
    if (j.key) setShown(j.key);
    if (sent) clearSent(sent);
    setConfirmRevoke(null);
    void load();
  };
  // After no answer, and from Try again: the keys are read again. One more with this name means it was made.
  const settleMake = async (sent: Sent, before: number | null, pressedAt: number) => {
    const read = await load();
    const namedKeys = read ? read.filter((k) => k.name === sent.name) : [];
    const named = namedKeys.length;
    const made = () => {
      clearSent(sent);
      setMsg(`The key "${sent.name}" was made, but the server's answer with it was lost, so it can't be shown. Revoke it and make another.`);
    };
    if (read && before !== null && named > before) return made();
    // The keys from before never loaded: a key by this name may be an earlier one (cross-exam round 39, D1). Its creation
    // time decides it where it can be read: made since the press (within the clock margin) is this press; all made
    // before it are earlier keys (sweep 2026-12-25).
    if (read && before === null && named > 0) {
      const since = namedKeys.map((k) => madeSincePress(k.createdAt, pressedAt));
      if (since.some((x) => x === true)) {
        // The clock margin lets a key made up to two minutes before the press count, so the sentence names when the key
        // was made: the person can tell an older working key from this press's before revoking anything (review round 44).
        const found = namedKeys.filter((_, i) => since[i] === true).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]!;
        const at = new Date(found.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        clearSent(sent);
        return setMsg(`A key named "${sent.name}" was made at ${at}. If that was this press, the server's answer with it was lost, so it can't be shown: revoke it and make another. If it was made before you pressed, it is an earlier key that still works.`);
      }
      if (since.every((x) => x === false)) return setUnsure({ sent, read: "older", before, pressedAt });
      return setUnsure({ sent, read: "unclear", before, pressedAt });
    }
    setUnsure({ sent, read: !read ? "failed" : "absent", before, pressedAt });
  };
  const canAgain = unsure !== null && unsure.read !== "failed";
  const make = () => {
    if (held && !canAgain) return;
    const sent: Sent = { name: name.trim(), ips: ips.trim(), mcp, upload, flows, meetings, activities };
    void post({ name: sent.name, scopes: ["read", ...(mcp ? ["mcp"] : []), ...(upload ? ["upload"] : []), ...(flows ? ["flows"] : []), ...(meetings ? ["meetings"] : []), ...(activities ? ["activities"] : [])], ...(sent.ips ? { allowedIps: sent.ips.split(/[\s,]+/).filter(Boolean) } : {}) }, sent);
  };
  if (state === "hidden") return null;
  return (
    <section aria-label="API keys" className="rounded-xl border border-default bg-surface p-4 text-xs">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><KeyRound className="h-4 w-4 text-brand" aria-hidden /> API keys</h3>
      <p className="mt-1 text-secondary">
        Read-only keys for outside tools: deals, accounts, contacts, calls, scores, people, team stats, coaching, to-dos, the company
        library and flows at <code>/api/v1/…</code>, sent as
        <code> Authorization: Bearer els_…</code>. A key reads your whole company (no call with an active hide, no transcripts),
        3 requests a second and 10,000 a day. Calls can be narrowed with <code>?since=</code>, <code>?until=</code> and
        <code>?repId=</code>, and one call&apos;s length, deal and talk numbers read at <code>/api/v1/calls/&#123;id&#125;</code>. The audit log is at <code>/api/v1/audit</code> while the key&apos;s maker is
        still a company admin. A key that &ldquo;also uploads calls&rdquo; can send a recording to <code>POST /api/v1/calls</code> for
        one of your reps; the rep confirms consent and picks their voice before it is scored. A key that &ldquo;also adds people to
        flows&rdquo; can put a deal&apos;s contact into a company flow, or take them out, at <code>POST /api/v1/flows</code> — never someone who
        asked not to be contacted. One that &ldquo;also books next calls&rdquo; can set a deal&apos;s next call at <code>POST /api/v1/meetings</code>. One that
        &ldquo;also logs emails and messages&rdquo; can put an email, message or meeting from another tool on a deal&apos;s timeline at
        <code>POST /api/v1/activities</code> — what happened and when, never its subject or words. Revoke any key you no longer use.
      </p>
      <p className="mt-1 text-secondary">
        AI assistants (Claude, ChatGPT, Copilot): add EloState as an MCP server at <code>{origin}/api/mcp</code> with
        a key that has “Also for AI assistants”. They can list deals, read a deal or account, find calls, ask about a deal
        or account from its calls, and write a deal&rsquo;s brief (saved on the deal, as yours). Nothing else is changed.
      </p>
      {/* F34.2: the reference — one list, tested against the route files so it can't drift. */}
      <details className="mt-2 rounded-lg border border-default p-2">
        <summary className="cursor-pointer font-medium text-primary">API reference ({API_REFERENCE.length} endpoints)</summary>
        <p className="mt-1 text-secondary">{API_RULES}</p>
        <table className="mt-2 w-full text-left" aria-label="API reference">
          <thead>
            <tr className="text-muted"><th className="pr-2 font-normal">Endpoint</th><th className="pr-2 font-normal">Key</th><th className="font-normal">What it gives</th></tr>
          </thead>
          <tbody>
            {API_REFERENCE.map((e) => (
              <tr key={`${e.method} ${e.path}`} className="border-t border-default align-top">
                <td className="whitespace-nowrap py-1 pr-2"><code>{e.method} {e.path}</code></td>
                <td className="py-1 pr-2 text-secondary">{e.scope === "upload" ? "also uploads" : e.scope === "flows" ? "also flows" : e.scope === "meetings" ? "also meetings" : e.scope === "activities" ? "also activities" : "read"}</td>
                <td className="py-1 text-secondary">{e.what}{e.params ? <span className="block text-muted">{e.params}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {/* Engage plan E17 (Gong F34.3): which way to take data out. The download half pointed at the Sources view until it
          left the screen (69f5060a, 2026-12-01); the Forecast board's CSV is the download still on screen. */}
      <p className="mt-1 text-secondary">
        <span className="font-medium text-primary">API or download?</span> Use a key for a tool that keeps in step with
        EloState — a data warehouse, a BI tool or your CRM: it reads page by page, as often as it needs, within the limits
        above, and its use shows below. For a one-off look in a spreadsheet, use Download CSV on the pipeline&apos;s Forecast view.
      </p>
      {shown && (
        <div className="mt-2 rounded-lg border border-brand/60 bg-brand/10 p-2" role="status">
          <p className="font-semibold text-primary">Copy this key now — it won&apos;t be shown again.</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <code className="break-all text-primary">{shown}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(shown).catch(() => setMsg("Couldn't copy — select the key instead."))} className="inline-flex items-center gap-1 rounded border border-default px-1.5 py-0.5"><Copy className="h-3 w-3" aria-hidden /> Copy</button>
            <button type="button" onClick={() => setShown(null)} className="text-muted hover:text-primary">I&apos;ve saved it</button>
          </p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={60} placeholder="What it's for, e.g. Data warehouse" aria-label="Key name" className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
        <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={mcp} onChange={(e) => setMcp(e.currentTarget.checked)} /> Also for AI assistants (MCP)</label>
        <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={upload} onChange={(e) => setUpload(e.currentTarget.checked)} /> Also uploads calls</label>
        <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={flows} onChange={(e) => setFlows(e.currentTarget.checked)} /> Also adds people to flows</label>
        <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={meetings} onChange={(e) => setMeetings(e.currentTarget.checked)} /> Also books next calls</label>
        <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={activities} onChange={(e) => setActivities(e.currentTarget.checked)} /> Also logs emails and messages</label>
        <button type="button" disabled={!name.trim() || busy || (held && !canAgain)} onClick={make} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{held && canAgain ? "Make a key again anyway" : "Make a key"}</button>
      </div>
      <input value={ips} onChange={(e) => setIps(e.currentTarget.value)} maxLength={600} placeholder="Only from these addresses (optional): 203.0.113.7, 198.51.100.0/24" aria-label="Trusted addresses" className="mt-1 w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
      {msg && <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">{msg}</p>}
      {held && unsure && (unsure.read === "absent" ? (
        <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">
          The server did not answer, and this key is not in the keys read just now, so it was probably not made: pressing Make a key again anyway sends it once more.
        </p>
      ) : unsure.read === "older" ? (
        <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">
          The server did not answer. The keys read just now include one named &ldquo;{unsure.sent.name}&rdquo;, but it was made before this press, so it is an earlier key and this press probably did not make one: pressing Make a key again anyway sends it once more.
        </p>
      ) : unsure.read === "unclear" ? (
        <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">
          The server did not answer, and the keys read just now include one named &ldquo;{unsure.sent.name}&rdquo;, but the keys from before could not be read, so it may be an earlier key: check it before revoking anything, and pressing Make a key again anyway makes another.
        </p>
      ) : (
        <LoadFailedLine onRetry={() => settleMake(unsure.sent, unsure.before, unsure.pressedAt)} className="mt-1 text-amber-700 dark:text-amber-300">
          The server did not answer, so this key may have been made, and the keys could not be read again. Check in a moment: making it again would make two if the first one went.
        </LoadFailedLine>
      ))}
      {state === "failed" && keys !== null && (
        <LoadFailedLine onRetry={() => load()} className="mt-2 text-secondary">Couldn&apos;t refresh the API keys. What is shown is from the last load and may be out of date.</LoadFailedLine>
      )}
      {state === "failed" && keys === null ? <LoadFailedLine onRetry={() => load()} className="mt-2 text-secondary">Couldn&apos;t load API keys.</LoadFailedLine> : keys && keys.length > 0 && (
        <ul className="mt-2 space-y-1">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-default p-2">
              <span className="font-medium text-primary">{k.name}</span>
              <code className="text-muted">{k.prefix}…</code>
              <span className="text-muted">{k.scopes.join(" + ")}</span>
              {k.allowedIps && k.allowedIps.length > 0 && <span className="text-muted" title={k.allowedIps.join(", ")}>only from {k.allowedIps.length === 1 ? k.allowedIps[0] : `${k.allowedIps.length} addresses`}</span>}
              <span className="text-secondary">{k.revokedAt ? `revoked ${new Date(k.revokedAt).toLocaleDateString()}` : k.makerLeft ? "stopped: the person who made it is no longer on the team" : `${k.requests24h} request${k.requests24h === 1 ? "" : "s"} in 24 h${k.lastUsedAt ? ` · last ${new Date(k.lastUsedAt).toLocaleString()}` : " · never used"}`}</span>
              {!k.revokedAt && (confirmRevoke === k.id ? (
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-secondary">Revoke it? Anything using it stops working now.</span>
                  <button type="button" disabled={busy} onClick={() => void post({ revoke: k.id })} className="font-semibold text-primary hover:underline disabled:opacity-50">Revoke</button>
                  <button type="button" onClick={() => setConfirmRevoke(null)} className="text-muted hover:text-primary">Keep it</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmRevoke(k.id)} className="ml-auto text-muted hover:text-primary">Revoke…</button>
              ))}
            </li>
          ))}
        </ul>
      )}
      {usage === "failed" ? <LoadFailedLine onRetry={() => load()} className="mt-2 text-secondary">Couldn&apos;t load API usage.</LoadFailedLine> : usage && keys && keys.length > 0 && (
        <div className="mt-3">
          <h4 className="font-semibold text-primary">Usage, last 7 days</h4>
          {usage.lines.length === 0 ? <p className="mt-1 text-secondary">No requests in the last 7 days.</p> : (
            <div className="overflow-x-auto"><table className="mt-1 w-full text-left">
              <thead className="text-muted"><tr><th className="py-0.5 font-medium">Key</th><th className="font-medium">Route</th><th className="text-right font-medium">Requests</th><th className="text-right font-medium">Errors</th><th className="text-right font-medium" title="Refused for more than 3 a second">Too fast</th></tr></thead>
              <tbody>
                {usage.lines.map((l) => (
                  <tr key={`${l.keyId} ${l.route}`} className="border-t border-default">
                    <td className="py-0.5 text-primary">{keys.find((k) => k.id === l.keyId)?.name ?? "A key"}</td>
                    <td><code className="text-secondary">{l.route}</code></td>
                    <td className="text-right text-primary">{l.requests.toLocaleString()}</td>
                    <td className="text-right text-secondary">{l.errors.toLocaleString()}</td>
                    <td className="text-right text-secondary">{l.limited.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {usage.partial && <p className="mt-1 text-muted">Counts cover the newest 50,000 requests only; the week had more.</p>}
        </div>
      )}
    </section>
  );
}
