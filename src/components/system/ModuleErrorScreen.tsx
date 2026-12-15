"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";

/**
 * What a module shows when one of its pages throws while drawing (audit 2026-12-15).
 *
 * Rendered by a module's own error.tsx, so the module's shell stays around it. Sales Coach and Remote Sales had none:
 * a crash fell through to the dashboard boundary, which sits outside their shells, so a rep lost their product's
 * frame and saw the main ELOSTATE sidebar with a "Command Center" link. The crash text is logged, never shown; the
 * digest is what support needs to find the server log.
 */
export function ModuleErrorScreen({
  error,
  reset,
  moduleName,
  homeHref,
  homeLabel,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  moduleName: string;
  homeHref: string;
  homeLabel: string;
}) {
  useEffect(() => {
    console.error(`[${moduleName}] error boundary caught:`, error);
  }, [error, moduleName]);

  return (
    <div role="alert" className="flex-1 flex items-center justify-center px-4 md:px-8 py-12">
      <div className="max-w-md w-full text-center space-y-5">
        <div className="w-12 h-12 mx-auto rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-700 dark:text-red-300">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="text-[10px] uppercase tracking-widest font-bold text-red-700 dark:text-red-300">{moduleName} hit an error</p>
          <h1 className="text-lg font-semibold text-primary">We couldn&apos;t show this page.</h1>
          <p className="text-xs text-muted leading-relaxed">Retry usually fixes it. If it doesn&apos;t, go back to {homeLabel} and try again.</p>
        </div>
        {error.digest && (
          <p className="text-[11px] text-muted">
            If this keeps happening, send us this reference: <span className="font-mono">{error.digest}</span>
          </p>
        )}
        <div className="flex items-center gap-2 justify-center">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 bg-ember-400 hover:bg-ember-500 text-[#09090B] font-semibold px-4 py-2 rounded-md text-xs transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
          <Link
            href={homeHref}
            className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-primary border border-default hover:border-strong px-4 py-2 rounded-md transition-colors"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            {homeLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
