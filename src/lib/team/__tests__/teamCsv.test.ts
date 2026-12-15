import { describe, it, expect } from "vitest";
import { parseTeamCsv, planImport, splitCsv } from "../teamCsv";

const invitable = (r: string) => ["Member", "Lead", "CEO"].includes(r);

describe("splitCsv", () => {
  it("handles quotes, doubled quotes, commas inside quotes, CRLF, a BOM and blank lines", () => {
    expect(splitCsv('﻿email,role\r\n"a@x.com","Lead"\r\n\r\n"b,""q""@x.com",Member\n')).toEqual([
      ["email", "role"], ["a@x.com", "Lead"], ['b,"q"@x.com', "Member"],
    ]);
  });
});

describe("parseTeamCsv", () => {
  it("reads email, role and manager_email in any order and case", () => {
    const r = parseTeamCsv("Manager Email,EMAIL,Role\nboss@x.com,Ann@X.com,Lead\n,bob@x.com,\n", invitable);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { line: 2, email: "ann@x.com", role: "Lead", managerEmail: "boss@x.com" },
      { line: 3, email: "bob@x.com", role: null, managerEmail: null },
    ]);
  });
  it("reports every bad row by line, and an unknown column only as a warning", () => {
    const r = parseTeamCsv("email,role,manager_email,phone\nnot-an-email,,,1\na@x.com,Wizard,,\nb@x.com,,b@x.com,\nc@x.com,,,\nc@x.com,,,\n", invitable);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 6]);
    expect(r.warnings).toEqual(["Ignored column: phone."]);
  });
  it("needs an email column and refuses more than 200 people", () => {
    expect(parseTeamCsv("name\nAnn\n", invitable).errors[0]!.message).toMatch(/email/);
    expect(parseTeamCsv("email\n" + Array.from({ length: 201 }, (_, i) => `p${i}@x.com`).join("\n"), invitable).errors[0]!.message).toMatch(/200/);
  });
});

describe("parseTeamCsv — files as spreadsheets write them (2026-12-15)", () => {
  it("names the file's own line after a blank row or a quoted line break", () => {
    const r = parseTeamCsv('email,role\n\na@x.com,Lead\n"b\n@x.com",\n\n\nnot-an-email,\n', invitable);
    expect(r.errors.map((e) => e.line)).toEqual([4, 8]);
  });
  it("reads a semicolon-separated file", () => {
    const r = parseTeamCsv("email;role;manager_email\nann@x.com;Lead;boss@x.com\n", invitable);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([{ line: 2, email: "ann@x.com", role: "Lead", managerEmail: "boss@x.com" }]);
  });
  it("matches a role whatever its case, and still refuses one that is not a role", () => {
    const r = parseTeamCsv("email,role\na@x.com,lead\nb@x.com,MEMBER\nc@x.com,wizard\n", invitable, ["Member", "Lead", "CEO"]);
    expect(r.rows.map((x) => x.role)).toEqual(["Lead", "Member"]);
    expect(r.errors).toEqual([{ line: 4, message: '"wizard" isn\'t a role you can invite with.' }]);
  });
});

describe("planImport", () => {
  const accounts = new Map([["ann@x.com", ["u-ann"]], ["boss@x.com", ["u-boss"]], ["two@x.com", ["u-a", "u-b"]], ["gone@x.com", ["u-gone"]]]);
  const members = new Map([
    ["u-ann", { id: "u-ann", status: "active" }],
    ["u-boss", { id: "u-boss", status: "active" }],
    ["u-a", { id: "u-a", status: "active" }],
    ["u-b", { id: "u-b", status: "active" }],
    ["u-gone", { id: "u-gone", status: "removed" }],
  ]);
  it("members get their manager set now; new people are invited and get theirs after joining", () => {
    const plan = planImport([
      { line: 2, email: "ann@x.com", role: null, managerEmail: "boss@x.com" },
      { line: 3, email: "new@x.com", role: "Lead", managerEmail: "boss@x.com" },
      { line: 4, email: "pend@x.com", role: null, managerEmail: "new@x.com" },
      { line: 5, email: "ann2@x.com", role: null, managerEmail: "nobody@x.com" },
      { line: 6, email: "two@x.com", role: null, managerEmail: null },
      { line: 7, email: "gone@x.com", role: null, managerEmail: null },
    ], accounts, members, new Set(["pend@x.com"]));
    expect(plan.map((p) => [p.line, p.person, p.manager])).toEqual([
      [2, "member", "set"], [3, "invite", "on_join"], [4, "pending", "after_join"],
      [5, "invite", "not_found"], [6, "ambiguous", "none"], [7, "invite", "none"],
    ]);
    expect(plan[0]).toMatchObject({ personId: "u-ann", managerId: "u-boss" });
    expect(plan[1]).toMatchObject({ manager: "on_join", managerId: "u-boss" }); // carried on the invitation (0288)
  });
});

describe("planImport — role changes for existing members (F2.8, 2026-11-25)", () => {
  const accounts = new Map([["ann@x.com", ["u-ann"]], ["bo@x.com", ["u-bo"]]]);
  const members = new Map([
    ["u-ann", { id: "u-ann", status: "active", role: "Member" }],
    ["u-bo", { id: "u-bo", status: "active", role: "Manager" }],
  ]);
  it("a different role is a change from the current one; the same or a blank role is none", () => {
    const plan = planImport([
      { line: 2, email: "ann@x.com", role: "Manager", managerEmail: null },
      { line: 3, email: "bo@x.com", role: "Manager", managerEmail: null },
      { line: 4, email: "bo@x.com", role: null, managerEmail: null },
    ], accounts, members, new Set());
    expect(plan.map((p) => p.roleFrom)).toEqual(["Member", null, null]);
    expect(plan.map((p) => p.roleChanges)).toEqual([true, false, false]);
  });
  it("a member with no role yet (null) getting one IS a change (review 2026-11-25)", () => {
    const plan = planImport([{ line: 2, email: "ann@x.com", role: "Manager", managerEmail: null }], accounts, new Map([["u-ann", { id: "u-ann", status: "active", role: null }]]), new Set());
    expect(plan[0]).toMatchObject({ roleChanges: true, roleFrom: null });
  });
});

describe("team CSV — remove (2026-11-26, F2.8)", () => {
  it("action remove names only the email; another action or a role on a remove row is an error", async () => {
    const { parseTeamCsv } = await import("../teamCsv");
    const ok = parseTeamCsv("email,action\nbo@x.com,remove\nana@x.com,\n", () => true);
    expect(ok.errors).toEqual([]);
    expect(ok.rows.map((r) => [r.email, r.remove === true])).toEqual([["bo@x.com", true], ["ana@x.com", false]]);
    expect(parseTeamCsv("email,action\nbo@x.com,delete\n", () => true).errors[0]!.message).toMatch(/isn't an action/);
    expect(parseTeamCsv("email,role,action\nbo@x.com,Manager,remove\n", () => true).errors[0]!.message).toMatch(/only the email/);
  });
  it("a remove row never invites: an active member is removed, anyone else is 'not on your team'", async () => {
    const { planImport } = await import("../teamCsv");
    const plan = planImport(
      [{ line: 2, email: "bo@x.com", role: null, managerEmail: null, remove: true }, { line: 3, email: "new@x.com", role: null, managerEmail: null, remove: true }],
      new Map([["bo@x.com", ["u-bo"]]]),
      new Map([["u-bo", { id: "u-bo", status: "active", role: "Member" }]]),
      new Set(),
    );
    expect(plan.map((p) => [p.email, p.removal, p.person])).toEqual([["bo@x.com", "remove", "member"], ["new@x.com", "not_member", "pending"]]);
  });
});

