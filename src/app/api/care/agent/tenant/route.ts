import { emailConfigured } from "@/lib/care/email/configured";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { isProductContextCodeManaged } from "@/lib/care/config";
import { deferredColumnsToDrop } from "@/lib/care/deferredColumns";

/**
 * GET /api/care/agent/tenant
 *
 * Returns the calling user's company tenant config. Includes the
 * embed_token + allowed_origins + plan/quota fields that are
 * NEVER exposed publicly via the bootstrap endpoint.
 *
 * PATCH /api/care/agent/tenant
 *
 * Update widget appearance, AI personality, allowed origins,
 * branding. Company admins only (CEO / COO / admin). Embed token
 * is regenerable but not editable directly — POST a separate
 * action for rotation.
 */

// Local requireCompanyAdmin replaced by the shared
// requireCareAgent helper + admin role check at the call site.
// Same effective gate; consistent shape across routes.

export async function GET() {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.isAdmin || !auth.companyId) {
    return NextResponse.json(
      { error: "Company admin only." },
      { status: 403 }
    );
  }
  const ctx = { companyId: auth.companyId };
  const admin = createAdminClient();
  // Upsert-then-read so two concurrent first-loads (e.g. CEO and
  // COO opening the settings page at the same moment) can't race
  // into a unique-constraint 500. ignoreDuplicates means the
  // existing row wins; the follow-up select returns whichever
  // landed first.
  await admin
    .from("care_tenant_config")
    .upsert(
      { company_id: ctx.companyId },
      { onConflict: "company_id", ignoreDuplicates: true }
    )
    .then((r) => {
      // Review 2026-12-14: logged; the read below answers 500 if the row is still missing.
      if (r.error) console.error(`[care/agent/tenant] ensure-row upsert failed: ${r.error.message}`);
    });
  const { data, error: cfgErr } = await admin
    .from("care_tenant_config")
    .select("*")
    .eq("company_id", ctx.companyId)
    .single();
  // A failed read is not an empty config (review 2026-12-14): the settings form would show defaults, and a save from
  // it would write them over the real settings.
  if (cfgErr) {
    console.error(`[care/agent/tenant] config read failed company=${ctx.companyId}: ${cfgErr.message}`);
    return NextResponse.json({ error: "Couldn't load your settings right now." }, { status: 500 });
  }
  // Derive the full inbound email address from the tenant's
  // local part + the deployment-level host domain. The host
  // domain isn't a tenant-config column because it's the same
  // for every tenant on this deployment (set once in env).
  const emailHostDomain = process.env.CARE_EMAIL_HOST_DOMAIN ?? null;
  const inboundEmailAddress =
    data?.inbound_email_local_part && emailHostDomain
      ? `${data.inbound_email_local_part}@${emailHostDomain}`
      : null;
  return NextResponse.json({
    config: data,
    inboundEmailAddress,
    emailHostDomain,
    // Review 2026-12-14: the address needs only the host domain, but agent replies also need the Postmark token. The
    // page said replies are emailed back whenever an address showed; this lets it say when they will not be.
    outboundEmailConfigured: emailConfigured(),
    // True for the ELOSTATE tenant: its product context is authoritative in code
    // (ELOSTATE_PRODUCT_KNOWLEDGE), so an edit to `ai_product_context` here has no effect.
    // The settings UI reads this to say so, rather than the edit silently doing nothing.
    productContextManagedInCode: isProductContextCodeManaged(ctx.companyId),
  });
}

const PatchBody = z.object({
  allowedOrigins: z.array(z.string().min(1).max(400)).max(50).optional(),
  active: z.boolean().optional(),
  widgetColor: z.string().min(1).max(20).optional(),
  widgetGreeting: z.string().min(1).max(200).optional(),
  widgetSubtitle: z.string().min(1).max(200).optional(),
  widgetPosition: z.enum(["bottom-right", "bottom-left"]).optional(),
  // widgetLogoUrl is INTENTIONALLY NOT accepted via PATCH — per
  // the 2026-06-20 pre-ship audit Persona 3 finding, allowing
  // arbitrary URLs here would let an admin bypass the
  // /api/care/agent/tenant/logo upload endpoint's image-type check
  // and point the customer-facing widget at any external URL
  // (phishing surface, tracking pixels, malicious SVG). The logo
  // can ONLY be set via the dedicated upload endpoint, which
  // writes to our widget-logos bucket and stores the public URL.
  // Use DELETE /api/care/agent/tenant/logo to clear.
  companyDisplayName: z.string().max(200).optional().nullable(),
  replySignature: z.string().max(400).optional().nullable(),
  aiProductContext: z.string().max(8000).optional().nullable(),
  // How Jeff should ASSIST (0202). Same 8k cap as product-context — it feeds every reply, so keep it lean.
  aiAssistanceGuidance: z.string().max(8000).optional().nullable(),
  aiTone: z.enum(["warm", "formal", "casual", "direct"]).optional(),
  aiResponseLength: z.enum(["short", "medium", "long"]).optional(),
  // Per-tenant agent name (migration 0064). Sanitized via Zod
  // refine to strip control characters BEFORE the DB layer's
  // CHECK constraint sees it — defense in depth against the
  // prompt-injection vector named in the 2026-06-20 pre-ship
  // audit. The refine returns the cleaned string; the CHECK
  // constraint at the DB rejects anything that slips through.
  aiName: z
    .string()
    .min(1)
    .max(50)
    // Strip dangerous Unicode classes (defense in depth against
    // prompt injection into the LLM system prompt). Per the
    // 2026-06-24 audit (H1): the old [\x00-\x1F\x7F] range missed
    // U+2028 LINE SEPARATOR, U+2029 PARAGRAPH SEPARATOR, the C1
    // controls (U+0080-U+009F), and zero-width chars — all of
    // which can break a name across lines or obfuscate inside an
    // LLM prompt. \p{C} = control+format+unassigned+surrogate+
    // private-use; \p{Zl} = line separator; \p{Zp} = paragraph
    // separator. Legitimate names (emoji, accents, CJK, Arabic,
    // normal U+0020 spaces) are all preserved. DB CHECK is the
    // backstop (migration 0066).
    .transform((s) => s.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim())
    .refine((s) => s.length >= 1 && s.length <= 50, {
      message: "Agent name must be 1-50 printable characters.",
    })
    .optional(),
  // Phase 9 voice — ElevenLabs voice ID. Freeform text rather
  // than enum so tenants can use any voice from the ElevenLabs
  // library (the settings UI surfaces a curated picker but
  // accepts overrides). NULL → use deployment default (Antoni).
  voiceId: z.string().max(64).optional().nullable(),
  // Handover capture (0188) — the business type that drives the concern-topic list on
  // the customer handoff card and whether the order-number field appears.
  businessType: z.enum(["general", "ecommerce"]).optional(),
});

export async function PATCH(req: NextRequest) {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.isAdmin || !auth.companyId) {
    return NextResponse.json(
      { error: "Company admin only." },
      { status: 403 }
    );
  }
  const ctx = { companyId: auth.companyId };
  const body = await readBody(req, PatchBody);
  if (body instanceof NextResponse) return body;

  // Map camelCase → snake_case for the DB columns.
  const patch: Record<string, unknown> = {};
  if (body.allowedOrigins !== undefined) patch.allowed_origins = body.allowedOrigins;
  if (body.active !== undefined) patch.active = body.active;
  if (body.widgetColor !== undefined) patch.widget_color = body.widgetColor;
  if (body.widgetGreeting !== undefined) patch.widget_greeting = body.widgetGreeting;
  if (body.widgetSubtitle !== undefined) patch.widget_subtitle = body.widgetSubtitle;
  if (body.widgetPosition !== undefined) patch.widget_position = body.widgetPosition;
  // widget_logo_url intentionally not mapped — set via the
  // dedicated /api/care/agent/tenant/logo upload endpoint only.
  if (body.companyDisplayName !== undefined)
    patch.company_display_name = body.companyDisplayName;
  if (body.replySignature !== undefined) patch.reply_signature = body.replySignature;
  if (body.aiProductContext !== undefined)
    patch.ai_product_context = body.aiProductContext;
  if (body.aiAssistanceGuidance !== undefined)
    patch.ai_assistance_guidance = body.aiAssistanceGuidance;
  if (body.aiTone !== undefined) patch.ai_tone = body.aiTone;
  if (body.aiResponseLength !== undefined)
    patch.ai_response_length = body.aiResponseLength;
  if (body.aiName !== undefined) patch.ai_name = body.aiName;
  if (body.voiceId !== undefined) patch.voice_id = body.voiceId;
  if (body.businessType !== undefined) patch.business_type = body.businessType;

  const admin = createAdminClient();
  // Ensure a row exists (upsert by company_id).
  const { data, error } = await admin
    .from("care_tenant_config")
    .upsert({ company_id: ctx.companyId, ...patch }, { onConflict: "company_id" })
    .select("*")
    .single();

  if (error) {
    // Migration-coupling guard (A34/A26): some columns land with LATER migrations — business_type (0188)
    // and ai_assistance_guidance (0202). Until applied, one missing column rejects the ENTIRE upsert
    // (color, greeting, AI name — everything). Degrade: drop the deferrable column(s) and retry so every
    // other setting still persists; the deferred control is inert until its migration. Any OTHER error
    // stays loud (not swallowed into a false-ok).
    //
    // Ordered by migration: a missing EARLIER column implies the later ones are missing too (migrations
    // apply in order), so on a miss we drop that column AND every later-migration deferrable column.
    const DEFERRABLE = ["business_type", "ai_assistance_guidance"] as const;
    const toDrop = new Set(deferredColumnsToDrop(DEFERRABLE, patch, error));
    if (toDrop.size > 0) {
      const rest = Object.fromEntries(
        Object.entries(patch).filter(([k]) => !toDrop.has(k))
      );
      const retry = await admin
        .from("care_tenant_config")
        .upsert({ company_id: ctx.companyId, ...rest }, { onConflict: "company_id" })
        .select("*")
        .single();
      if (retry.error) {
        // Log the raw cause for the operator; return a generic message — don't hand a raw DB error to the
        // client, even an authenticated agent (defense in depth vs a compromised account; CWE-209). Audit 2026-07-27.
        // eslint-disable-next-line no-console
        console.error(`[care.tenant] 500 retry upsert failed companyId=${ctx.companyId}: ${retry.error.message}`);
        return NextResponse.json({ error: "Couldn't save settings." }, { status: 500 });
      }
      return NextResponse.json({
        config: retry.data,
        businessTypeDeferred: toDrop.has("business_type"),
        assistanceGuidanceDeferred: toDrop.has("ai_assistance_guidance"),
      });
    }
    // eslint-disable-next-line no-console
    console.error(`[care.tenant] 500 upsert failed companyId=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save settings." }, { status: 500 });
  }

  return NextResponse.json({ config: data });
}
