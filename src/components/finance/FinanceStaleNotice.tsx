import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The lasting notice a finance page shows when a load after the first failed and the page kept what it had (see
 * useLoadFailure). It replaced a toast that vanished after six seconds, after which a bill already approved still read
 * "draft" with an Approve button and nothing on screen said it might be out of date (cross-examination 2026-12-24).
 *
 * onRetry (supervisor 2026-12-24): Try again runs the page's load again, so the most common refresh failure no longer
 * needs a whole-page reload. A load that lands clears the notice; one that fails again says so (LoadFailedLine).
 */
export default function FinanceStaleNotice({
  reason,
  width = "max-w-5xl",
  onRetry,
}: {
  reason: string | null;
  width?: "max-w-4xl" | "max-w-5xl";
  onRetry?: () => void | Promise<unknown>;
}) {
  if (!reason) return null;
  const text = reason.charAt(0).toUpperCase() + reason.slice(1) + ".";
  const box = "rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm text-primary";
  return (
    // The page's own content width, so the notice lines up with the column under it (Periods is narrower).
    <div className={`px-4 md:px-6 ${width} mx-auto mt-3`}>
      {onRetry ? (
        <LoadFailedLine onRetry={onRetry} className={box}>
          {text}
        </LoadFailedLine>
      ) : (
        <p role="alert" className={box}>
          {text}
        </p>
      )}
    </div>
  );
}
