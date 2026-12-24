"use client";

import { useEffect, useState } from "react";
import { Building2, Loader2, Save } from "lucide-react";
import { supabaseEnabled } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";
import { errorText } from "@/lib/http/errorText";
import { browserTimeZone } from "@/lib/datetime/browserTimeZone";

/**
 * The company's name and time zone, for an account confined to one module (supervisor 2026-12-24). A company made from
 * a Remote Sales code starts on UTC (0224's default), and the only pages that changed it were the hub Settings and the
 * Schedule settings, both out of reach behind the lock, so a US team's "today", follow-up due dates and call briefs
 * were all a UTC day. It writes through the same route as the hub Settings page (/api/settings PATCH), sending only
 * these two fields, and it shows the form read-only when that route's verdict (`canEdit`) says the save would be
 * refused, rather than re-deciding who may edit (§2.2).
 */
export function CompanyBasicsPanel() {
  const toast = useToast();
  const [loading, setLoading] = useState(supabaseEnabled);
  const [loadError, setLoadError] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [saved, setSaved] = useState({ name: "", timezone: "UTC" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabaseEnabled) return;
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/settings");
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load the company settings.");
        if (!live) return;
        const n = data.company?.name ?? "";
        const tz = data.company?.timezone ?? "UTC";
        setName(n);
        setTimezone(tz);
        setSaved({ name: n, timezone: tz });
        setCanEdit(data.canEdit === true);
      } catch (err) {
        if (live) setLoadError(errorText(err, "Couldn't load the company settings."));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const device = browserTimeZone();
  const dirty = name.trim() !== saved.name.trim() || timezone.trim() !== saved.timezone.trim();

  const save = async () => {
    setError("");
    const n = name.trim();
    const tz = timezone.trim();
    if (!n && n !== saved.name.trim()) {
      setError("The company name can't be blank.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // Only what changed (cross-examination round 3): a stored name the form would refuse must not block a time zone fix.
        body: JSON.stringify({
          ...(n !== saved.name.trim() ? { name: n } : {}),
          ...((tz || "UTC") !== saved.timezone.trim() ? { timezone: tz || "UTC" } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Save failed.");
      // The zone as the database stored it (it keeps the zone list's spelling, so "america/chicago" reads back properly).
      const storedTz = typeof data.timezone === "string" && data.timezone ? data.timezone : tz || "UTC";
      const zoneChanged = storedTz !== saved.timezone.trim();
      setSaved({ name: n, timezone: storedTz });
      setName(n);
      setTimezone(storedTz);
      // The time zone note only when the zone changed (supervisor 2026-12-24): a name-only save says nothing about dates.
      if (zoneChanged) toast.success("Company saved", "Dates follow the new time zone from the next page you open.");
      else toast.success("Company saved");
    } catch (err) {
      setError(errorText(err, "Save failed."));
    } finally {
      setSaving(false);
    }
  };

  if (!supabaseEnabled) return null;

  if (loading) {
    return (
      <div className="glass-card p-6 flex items-center gap-2 text-xs text-muted">
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading the company settings…
      </div>
    );
  }

  return (
    <div className="glass-card p-6">
      <h2 className="text-sm font-semibold text-primary mb-1 flex items-center gap-2">
        <Building2 className="w-4 h-4 text-brand" aria-hidden /> Company
      </h2>
      <p className="text-xs text-muted leading-relaxed max-w-md mb-4">
        The time zone decides what &ldquo;today&rdquo; is for your team: the Today page, follow-up due dates and call
        briefs.
      </p>
      {loadError ? (
        <p role="alert" className="text-xs text-red-500">
          {loadError}
        </p>
      ) : (
        <>
          {!canEdit && (
            <p className="text-xs text-secondary mb-4">Only a company admin can change these. You can see them here.</p>
          )}
          <fieldset disabled={!canEdit || saving} className="space-y-4 min-w-0 disabled:opacity-60">
            <div className="space-y-1.5">
              <label htmlFor="company-name" className="block text-xs font-medium text-secondary">
                Company name
              </label>
              <input
                id="company-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={200}
                className="w-full rounded-lg border border-default bg-base px-3 py-2 text-sm text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="company-timezone" className="block text-xs font-medium text-secondary">
                Time zone
              </label>
              <input
                id="company-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/New_York"
                maxLength={80}
                className="w-full rounded-lg border border-default bg-base px-3 py-2 text-sm text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
              {device && device !== timezone.trim() && (
                <button
                  type="button"
                  onClick={() => setTimezone(device)}
                  className="text-xs text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                >
                  Use this device&rsquo;s time zone ({device})
                </button>
              )}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="mt-3 text-xs text-red-500">
              {error}
            </p>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Save className="w-3.5 h-3.5" aria-hidden />}
              Save
            </button>
          )}
        </>
      )}
    </div>
  );
}
