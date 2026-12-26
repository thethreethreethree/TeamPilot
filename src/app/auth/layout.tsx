import { TopNotices } from "@/components/system/TopNotices";

// Forgot password and reset password stop working in a database outage too, so they show the outage line like the
// sign-in page, with their content below the bar (review round 57).
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TopNotices />
      <div className="pt-[var(--top-notices-h,0px)]">{children}</div>
    </>
  );
}
