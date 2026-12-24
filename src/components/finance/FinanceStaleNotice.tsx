/**
 * The lasting notice a finance page shows when a load after the first failed and the page kept what it had (see
 * useLoadFailure). It replaced a toast that vanished after six seconds, after which a bill already approved still read
 * "draft" with an Approve button and nothing on screen said it might be out of date (cross-examination 2026-12-24).
 */
export default function FinanceStaleNotice({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return (
    <div className="px-4 md:px-6 max-w-5xl mx-auto mt-3">
      <p role="alert" className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm text-primary">
        {reason.charAt(0).toUpperCase() + reason.slice(1)}.
      </p>
    </div>
  );
}
