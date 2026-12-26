import { notFound } from "next/navigation";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { getVendorCompanyId, isVendorAdmin } from "@/lib/crm/vendorAuth";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Support requests" };

export const dynamic = "force-dynamic";

/**
 * Layout for /dashboard/admin/support — EloState support's inbox of reports customers chose to send (C-COM-14,
 * 2026-12-26; 0602). The same vendor-admin predicate as /api/admin/support, and notFound() rather than a redirect, so a
 * customer admin who guesses the URL learns nothing. The data is independently gated by the API and support_inbox().
 */
export default async function AdminSupportLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCurrentAuthContext();
  if (!isVendorAdmin(ctx, getVendorCompanyId())) notFound();
  return <>{children}</>;
}
