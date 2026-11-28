import type { Metadata } from "next";

/** A shared call (RSS Phase 10) is for the person it was sent to: never indexed, never followed, no canonical. */
export const metadata: Metadata = { title: "A shared call", robots: { index: false, follow: false }, alternates: { canonical: null } };

export default function ShareLayout({ children }: { children: React.ReactNode }) {
  return children;
}
