import type { Metadata } from "next";

// The browser tab names the section (2026-12-15): every C.A.R.E tab used to read the same, so a user with several open,
// or a screen reader announcing the page, could not tell them apart.
export const metadata: Metadata = { title: "Raw Conversation Data" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
