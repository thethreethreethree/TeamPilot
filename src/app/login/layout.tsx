import type { Metadata } from "next";

// The sign-in tab says what it is (2026-12-15); it used to read only "ELOSTATE", like every other page.
export const metadata: Metadata = { title: "Sign in" };

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
