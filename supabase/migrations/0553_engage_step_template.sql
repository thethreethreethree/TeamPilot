-- 0553 — a done email step remembers the template it was written from (Gong gap C-ENG-05 "flow and template performance
-- analytics": per-template stats). Re-runnable.
--
--   · engage_activities.template_id — the email template (0466, by its template_id) the rep picked for this step's
--     email before marking it done. Null for every other activity, and for an email written without a template.
--     It is not a foreign key: a template is append-only versions sharing one template_id (0466), so there is no single
--     row to reference. The route checks the caller can see the template before saving it.
--   · Only a "complete_step" may carry one: a skip, a reply or a pause was not an email the template wrote.
--   · Not personal data (§3.1.1): it names reusable text, never a customer; erasure does not read it.
--   · engage_activities stays append-only (§3.1); this adds a column to new rows only.

alter table public.engage_activities add column if not exists template_id uuid;

alter table public.engage_activities drop constraint if exists engage_activities_template;
alter table public.engage_activities add constraint engage_activities_template
  check (template_id is null or action = 'complete_step');

create index if not exists engage_activities_template_idx on public.engage_activities (template_id, id) where template_id is not null;
