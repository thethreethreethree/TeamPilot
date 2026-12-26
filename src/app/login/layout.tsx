import type { Metadata } from "next";
import { TopNotices } from "@/components/system/TopNotices";

// The sign-in tab says what it is (2026-12-15); it used to read only "ELOSTATE", like every other page.
export const metadata: Metadata = { title: "Sign in" };

// The outage line shows here too: during a database outage sign-in can't work, and the page's own error can only say the
// server wasn't reached (review round 56).
export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TopNotices />
      <div className="pt-[var(--top-notices-h,0px)]">{children}</div>
    </>
  );
}
