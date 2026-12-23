import type { Metadata } from "next";

// The browser tab names the section (2026-12-15).
export const metadata: Metadata = { title: "Settings" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
