/**
 * Whole-dollar money for the pipeline, forecast and deal screens ($12,500). Thirteen components each carried their own
 * copy of this formatter (2026-12-24); they now share it. Under half a dollar shows as $0, never "-$0": Intl prints
 * -0.4 and even -0 as "-$0". Half a dollar and above round as Intl always did (-0.5 is "-$1"). Not
 * signDisplay: "negative", which older Safari rejects with a RangeError (and minimumFractionDigits: 0 is set beside
 * maximumFractionDigits: 0 for the same engines). A value that is not a number shows as a dash, never "$0": no amount was
 * recorded, and "$0" would state one (cross-examination 2026-12-24). null is still $0, as Intl always printed it.
 */
const WHOLE = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 });

export function wholeDollars(n: number | null | undefined): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "\u2014";
  return WHOLE.format(Math.abs(v) >= 0.5 ? v : 0);
}

/**
 * A change in whole dollars with its sign: "+$1,200", "\u2212$300". A change under half a dollar is "$0" with no sign:
 * "\u2212$0" and "+$0" claim a direction that rounding erased.
 */
export function signedWholeDollars(n: number): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "\u2014";
  if (Math.abs(v) < 0.5) return wholeDollars(0);
  return `${v < 0 ? "\u2212" : "+"}${wholeDollars(Math.abs(v))}`;
}
