import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WEBHOOK_EVENTS } from "../webhooks";

/**
 * 0445 (Engage E3): the app's webhook events and the database's must be the same list, both ways — an event the app
 * offers but the database refuses fails every save of that endpoint; one the database allows but the app doesn't list
 * can't be chosen. The LATEST migration that sets each check is read. The two deal events carry ids, stage and times
 * only (no deal name): the key check and the triggers' payloads must name the same keys. Executed proof: the rolled-back
 * live probe in docs/tbc/2026-12-06-engage-e3a-deal-webhooks.
 */
const dir = join(process.cwd(), "supabase/migrations");
const latest = (re: RegExp) => readdirSync(dir).filter((f) => f.endsWith(".sql") && re.test(readFileSync(join(dir, f), "utf8"))).sort().at(-1)!;
const listIn = (sql: string, anchor: string) => {
  const at = sql.lastIndexOf(anchor);
  const body = sql.slice(at, sql.indexOf(";", at));
  return [...body.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]!);
};

describe("webhook events: app and database agree (0445)", () => {
  it("endpoints may subscribe to exactly the app's events", () => {
    const sql = readFileSync(join(dir, latest(/add constraint webhook_endpoints_events_check/)), "utf8");
    expect(new Set(listIn(sql, "add constraint webhook_endpoints_events_check"))).toEqual(new Set(WEBHOOK_EVENTS));
  });
  it("deliveries allow exactly the app's events plus ping", () => {
    const sql = readFileSync(join(dir, latest(/add constraint webhook_deliveries_event_check/)), "utf8");
    expect(new Set(listIn(sql, "add constraint webhook_deliveries_event_check"))).toEqual(new Set([...WEBHOOK_EVENTS, "ping"]));
  });
  it("the deal events' payload keys match the key check, and no name is sent", () => {
    // Each from the migration that last defines it (0446 redefined the stage trigger).
    const sql = readFileSync(join(dir, latest(/add constraint webhook_deliveries_deal_keys_only/)), "utf8");
    const createdSql = readFileSync(join(dir, latest(/function public\.rss_webhook_on_deal_created\(\)/)), "utf8");
    const stageSql = readFileSync(join(dir, latest(/function public\.rss_webhook_on_deal_stage\(\)/)), "utf8");
    const at = sql.indexOf("add constraint webhook_deliveries_deal_keys_only");
    const check = sql.slice(at, sql.indexOf(";", at));
    const created = createdSql.slice(createdSql.indexOf("'deal.created', jsonb_build_object("), createdSql.indexOf("));", createdSql.indexOf("'deal.created', jsonb_build_object(")));
    const stage = stageSql.slice(stageSql.indexOf("'deal.stage_changed', jsonb_build_object("), stageSql.indexOf("));", stageSql.indexOf("'deal.stage_changed', jsonb_build_object(")));
    expect(stageSql).toContain("0446");
    const keys = (s: string) => [...s.matchAll(/(?<!->> )'([a-zA-Z]+)',/g)].map((m) => m[1]!).filter((k) => !k.includes("."));
    expect(keys(created).sort()).toEqual(["createdAt", "createdBy", "dealId", "repId"]);
    expect(keys(stage).sort()).toEqual(["changedAt", "changedBy", "dealId", "fromStage", "fromStatus", "repId", "stage", "status"]);
    for (const k of [...keys(created), ...keys(stage)]) expect(check).toContain(`'${k}'`);
    expect(created + stage).not.toMatch(/name|organization/);
  });
});
