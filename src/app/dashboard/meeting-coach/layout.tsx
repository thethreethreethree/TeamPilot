import type { Metadata } from "next";

// The browser tab names the page (2026-12-15): every dashboard tab used to read only "ELOSTATE".
export const metadata: Metadata = { title: { default: "Meeting Coach", template: "%s · Meeting Coach · ELOSTATE" } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
