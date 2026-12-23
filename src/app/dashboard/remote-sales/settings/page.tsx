"use client";

import { supabaseEnabled } from "@/lib/supabase/client";
import { useRemoteLeadState } from "@/lib/hooks/useCurrentUserRole";
import { ChangePasswordPanel } from "@/components/settings/ChangePasswordPanel";
import { TwoFactorPanel } from "@/components/settings/TwoFactorPanel";
import { LearningModePanel } from "@/components/settings/LearningModePanel";
import { ExperienceModePanel } from "@/components/settings/ExperienceModePanel";
import { QuotaTargetPanel } from "@/components/sales-coach/QuotaTargetPanel";
import { ScoreVisibilityPanel } from "@/components/sales-coach/ScoreVisibilityPanel";
import { CorpusEditor, ProductEditor } from "@/components/sales-coach/CoachingSourceEditors";
import { ThemePanel } from "@/components/settings/ThemePanel";
import { ProfilePanel } from "@/components/settings/ProfilePanel";
import { NotificationMutesPanel } from "@/components/settings/NotificationMutesPanel";
import { CompanyBasicsPanel } from "@/components/settings/CompanyBasicsPanel";

/**
 * Remote Sales → Settings (2026-12-24). A Remote-Sales-only account (0586) is confined to this module, so the account
 * settings it would find in the hub (password, two-factor sign-in) and the Sales Coach settings it would find there
 * (quota target, who sees scores) were out of reach (cross-examination C8). The same panels, so a change here is the
 * same change everywhere. A manager or admin also gets the team's quota target and score visibility, and what the coach
 * knows about how the company sells (the methodology and the product), which every call score and review reads
 * (supervisor 2026-12-24). Light or dark is here too: the hub sidebar that carried it is covered for a locked account.
 * Your name (the one on the leaderboard), notification mutes, and the company name and time zone came in the second
 * review: the time zone decides what day it is on Today, follow-up due dates and call briefs, and a company made from a
 * Remote Sales code starts on UTC.
 */
export default function RemoteSalesSettingsPage() {
  const leads = useRemoteLeadState() === true;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h2 className="text-base font-semibold text-primary">Settings</h2>
      <section aria-labelledby="rs-account" className="space-y-3">
        <h3 id="rs-account" className="text-sm font-semibold text-primary">Your account</h3>
        <ProfilePanel />
        <ThemePanel />
        <ChangePasswordPanel />
        {supabaseEnabled && <TwoFactorPanel />}
        <LearningModePanel />
        <ExperienceModePanel />
        {supabaseEnabled && <NotificationMutesPanel />}
      </section>
      {leads && (
        <section aria-labelledby="rs-team" className="space-y-3">
          <h3 id="rs-team" className="text-sm font-semibold text-primary">Your team</h3>
          <CompanyBasicsPanel />
          <QuotaTargetPanel />
          <ScoreVisibilityPanel />
          <ProductEditor />
          <CorpusEditor />
        </section>
      )}
    </div>
  );
}
