import type { Metadata } from "next";

/**
 * A collateral link (C-DEAL-69): a buyer-facing hop, never indexed or followed (sweep 2026-12-26). Set here rather than
 * as a <meta> in the page, so it replaces the root layout's "index, follow" instead of sitting beside it.
 */
export const metadata: Metadata = { title: "A shared link", robots: { index: false, follow: false }, alternates: { canonical: null } };

export default function CollateralLinkLayout({ children }: { children: React.ReactNode }) {
  return children;
}
