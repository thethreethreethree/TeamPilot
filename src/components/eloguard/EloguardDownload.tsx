"use client";

import { useEffect, useState } from "react";
import { downloadFile } from "@/lib/http/downloadFile";

const URL_ = "/api/eloguard/download";

/**
 * The Eloguard download button (2026-12-15). It asks the route first (HEAD) whether this company has a build, so a
 * company without one reads why before clicking, not after; the click itself reads the route's answer (downloadFile),
 * so a refusal is shown as a sentence instead of a raw error page.
 */
export function EloguardDownload({ version, noBuildText }: { version: string; noBuildText: string }) {
  const [access, setAccess] = useState<"checking" | "allowed" | "no_build" | "unknown">("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(URL_, { method: "HEAD" })
      .then((r) => {
        if (live) setAccess(r.ok ? "allowed" : r.status === 403 ? "no_build" : "unknown");
      })
      .catch(() => {
        if (live) setAccess("unknown");
      });
    return () => {
      live = false;
    };
  }, []);

  async function download() {
    setBusy(true);
    setError(null);
    const failed = await downloadFile(URL_, `eloguard-${version}.zip`, "Couldn't download Eloguard. Please try again.");
    setBusy(false);
    if (failed) setError(failed);
  }

  if (access === "no_build") {
    return (
      <p role="status" className="rounded-xl border border-default bg-surface p-4 text-sm text-secondary">
        {noBuildText}
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={download}
          disabled={busy || access === "checking"}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-ember-400 px-6 py-3 text-sm font-semibold text-[#09090B] transition-colors hover:bg-ember-500 disabled:opacity-60"
        >
          {busy ? "Preparing the download…" : "Download Eloguard"}
        </button>
        <span className="text-xs text-muted">Version {version} · .zip</span>
      </div>
      {access === "unknown" && !error && (
        <p role="alert" className="mt-2 text-xs text-muted">We couldn&apos;t check access just now. The download will tell you if it isn&apos;t available.</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-amber-700 dark:text-amber-300">
          {error}
        </p>
      )}
    </div>
  );
}
