import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import { EMPLOYEE_COLUMNS, rowToEmployee, type EmployeeRow } from "@/lib/schedule/employeeRow";

/**
 * Schedule Management System — Phase 5: the staff roster API (schedule_employee, 0221).
 *
 * GET  → the company's roster (RLS-scoped; any company member may read).
 * POST → create a staff member. MANAGER-ONLY (ctx.isAdmin) — this closes RQ6/S2: the roster write path,
 *        gated so a non-manager company member cannot add/alter staff. The manual add-form AND the
 *        PDF/Excel/CSV import both write through here (or its bulk sibling).
 *
 * Staff are STANDALONE (no Elostate account); company_id comes from the session, never the body.
 */

const EmployeeInput = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(60).nullish(),
  employmentType: z.string().trim().max(40).nullish(),
  skills: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  certifications: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  maxHoursWeek: z.number().nonnegative().max(168).nullish(),
  minHoursWeek: z.number().nonnegative().max(168).nullish(),
  status: z.enum(["active", "inactive"]).optional(),
});

export async function GET(_req: NextRequest) {
  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Manager-only, as events GET (F4): RLS (0230) lets only managers read these tables, so a non-manager would get an
  // empty answer that reads as "none" — a permission denial dressed as no data (review 2026-12-14).
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a manager can view the roster." }, { status: 403 });
  const sb = await createClient();
  try {
    const rows = await fetchAllPaged<EmployeeRow>(
      (from, to) =>
        sb
          .from("schedule_employee")
          .select(EMPLOYEE_COLUMNS)
          .eq("company_id", ctx.companyId)
          .order("name", { ascending: true })
          .order("id", { ascending: true }).range(from, to),
      { label: "schedule_employee roster" },
    );
    return NextResponse.json({ employees: rows.map(rowToEmployee) });
  } catch (e) {
    console.error("[schedule/employees] read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the roster." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "schedule-employee-create", windowMs: 60_000, max: 120 });
  if (limited) return limited;

  const body = await readBody(req, EmployeeInput);
  if (body instanceof NextResponse) return body;

  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // RQ6 manager-only write gate: only a company admin/manager may add staff.
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a manager can add staff." }, { status: 403 });

  const sb = await createClient();
  const { data, error } = await sb
    .from("schedule_employee")
    .insert({
      company_id: ctx.companyId, // server-resolved, never from the body (tenant-pin)
      name: body.name,
      role: body.role ?? null,
      employment_type: body.employmentType ?? null,
      skills: body.skills ?? [],
      certifications: body.certifications ?? [],
      max_hours_week: body.maxHoursWeek ?? null,
      min_hours_week: body.minHoursWeek ?? null,
      status: body.status ?? "active",
    })
    .select(EMPLOYEE_COLUMNS)
    .single();
  if (error || !data) {
    console.error("[schedule/employees] create failed:", error?.message);
    return NextResponse.json({ error: "Couldn't add the staff member." }, { status: 500 });
  }
  return NextResponse.json({ employee: rowToEmployee(data as EmployeeRow) }, { status: 201 });
}
