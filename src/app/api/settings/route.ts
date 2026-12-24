import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { isRefusedTimezone, isValidTz, TZ_REFUSED_TEXT } from "@/lib/schedule/settings";

// Per TT.md A21 audit (2026-06-18) HIGH finding — until this fix the
// PATCH handler used a manual `for ... if (body[f] !== undefined)` loop
// against this ALLOWED_FIELDS list. The check rejected extras but didn't
// validate types or bounds — a caller could set `name: 42` or
// `timezone: "..."*10kb` and it would land in companies. Replaced with
// a zod schema that types AND bounds each field.
const ALLOWED_FIELDS = [
  "name",
  "industry",
  "size",
  "stage",
  "goals",
  "timezone",
  "llm_provider_preference",
] as const;

// 2026-06-18 fix: original schema rejected null and used wrong type
// for goals. The Settings page sends `field || null` for every
// optional text field, which means cleared inputs hit the API as
// null — and the schema's `.optional()` only accepts undefined, not
// null. Also `goals` is stored as a string[] in the DB (jsonb), not
// a string. Both shapes corrected. .strict() retained so unknown
// fields still get rejected — that's the security hygiene the
// original Zod fix was meant to add.
const SettingsPatchSchema = z
  .object({
    // A blank name left the company with no name on every screen (review 2026-12-14).
    name: z.string().trim().min(1, "The company name can't be blank.").max(200).optional(),
    industry: z.string().max(120).nullable().optional(),
    size: z.string().max(40).nullable().optional(),
    stage: z.string().max(80).nullable().optional(),
    goals: z.array(z.string().max(200)).max(40).nullable().optional(),
    // The same check the schedule settings route makes (review 2026-12-14): an unknown zone was saved here and then
    // read back as UTC everywhere (isValidTz in getScheduleSettings), so business days and quarters quietly shifted.
    timezone: z.string().max(80).refine((tz) => isValidTz(tz), "Not a valid time zone (for example America/New_York).").optional(),
    llm_provider_preference: z
      .enum(["deepseek", "anthropic"])
      .nullable()
      .optional(),
  })
  .strict();

/**
 * GET  /api/settings — returns the current company's settings + active LLM provider
 * PATCH /api/settings — updates the allowlisted fields above
 *
 * The UI uses these to render the Settings page. There is no separate
 * `settings` table — settings ARE the company row (per migration 0009).
 */

export async function GET() {
  if (!supabaseEnabled) {
    return NextResponse.json(
      { error: "Live mode required." },
      { status: 400 }
    );
  }
  const ctx = await getCurrentAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Not authenticated or no company." },
      { status: 401 }
    );
  }
  const companyId = ctx.companyId;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("companies")
    .select(
      "id, name, industry, size, stage, goals, timezone, llm_provider_preference, ai_guidance_enabled, ai_guidance_unlock_at, ai_guidance_enabled_at, updated_at"
    )
    .eq("id", companyId)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[settings GET] failed to load company:", error);
    return NextResponse.json(
      { error: "Couldn't load settings." },
      { status: 500 }
    );
  }

  // Report which provider is actually active right now — independent of stored
  // preference, since the env may not have a key for the preferred provider.
  const envProvider = process.env.LLM_PROVIDER?.toLowerCase();
  const hasDeepseek = Boolean(process.env.DEEPSEEK_API_KEY);
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  let activeProvider: string | null = null;
  let activeReason = "";
  if (envProvider === "deepseek") {
    activeProvider = hasDeepseek ? "deepseek" : null;
    activeReason = hasDeepseek
      ? "LLM_PROVIDER=deepseek"
      : "LLM_PROVIDER=deepseek but DEEPSEEK_API_KEY missing";
  } else if (envProvider === "anthropic") {
    activeProvider = hasAnthropic ? "anthropic" : null;
    activeReason = hasAnthropic
      ? "LLM_PROVIDER=anthropic"
      : "LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY missing";
  } else if (hasDeepseek) {
    activeProvider = "deepseek";
    activeReason = "DEEPSEEK_API_KEY present (primary per AMD-003)";
  } else if (hasAnthropic) {
    activeProvider = "anthropic";
    activeReason = "ANTHROPIC_API_KEY present (alternate)";
  } else {
    activeReason = "no LLM provider key configured";
  }

  return NextResponse.json({
    company: data,
    // The PATCH verdict, returned so the page shows the form read-only instead of failing at Save (§2.2).
    canEdit: ctx.isAdmin,
    llm: {
      preference: data.llm_provider_preference,
      activeProvider,
      activeReason,
    },
  });
}

export async function PATCH(req: NextRequest) {
  if (!supabaseEnabled) {
    return NextResponse.json(
      { error: "Live mode required." },
      { status: 400 }
    );
  }
  const ctx = await getCurrentAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Not authenticated or no company." },
      { status: 401 }
    );
  }
  // Company-wide settings (name, AI provider) are leadership's (2026-12-10 audit). The same rule as the schedule
  // settings route and the 0111/0226 column guards: isAdminRole (CEO/COO/admin). Before this, any member could
  // rename the company or switch its AI provider for everyone.
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { error: "Only a manager can change company settings." },
      { status: 403 }
    );
  }
  const companyId = ctx.companyId;
  const body = await readBody(req, SettingsPatchSchema);
  if (body instanceof NextResponse) return body;
  const patch: Record<string, unknown> = {};
  for (const f of ALLOWED_FIELDS) {
    if (body[f] !== undefined) patch[f] = body[f];
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: "No mutable fields provided." },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: saved, error } = await supabase
    .from("companies")
    .update(patch)
    .eq("id", companyId)
    .select("id, timezone");
  if (isRefusedTimezone(error)) return NextResponse.json({ error: TZ_REFUSED_TEXT }, { status: 400 });
  if (error) {
    console.error("[settings PATCH] failed to save settings:", error);
    return NextResponse.json({ error: "Couldn't save settings." }, { status: 500 });
  }
  // A write the row rules refused returns no error and no row (review 2026-12-14): it is not saved.
  if (!saved?.length) return NextResponse.json({ error: "Settings weren't saved: you can't change this company's settings." }, { status: 403 });
  // The zone as stored (2026-12-24): 0587 keeps the zone list's own spelling, so a form can show what was saved.
  const tz = (saved[0] as { timezone?: unknown }).timezone;
  return NextResponse.json({ ok: true, ...(typeof tz === "string" ? { timezone: tz } : {}) });
}
