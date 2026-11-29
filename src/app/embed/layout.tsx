import type { Metadata } from "next";

/** An embedded call (RSS Phase 10b): framed in someone else's page, never indexed or followed. */
export const metadata: Metadata = { title: "A call", robots: { index: false, follow: false }, alternates: { canonical: null } };

export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return children;
}
