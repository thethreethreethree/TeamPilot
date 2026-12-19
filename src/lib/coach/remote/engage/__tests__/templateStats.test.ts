import { describe, it, expect } from "vitest";
import { templateStats } from "../flows";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
type A = Parameters<typeof templateStats>[0][number];
const send = (id: number, en: string, templateId: string | null, emailStep = true): A => ({ id, enrolmentId: en, action: "complete_step", emailStep, templateId });
const reply = (id: number, en: string): A => ({ id, enrolmentId: en, action: "replied", emailStep: false, templateId: null });

describe("templateStats (0553)", () => {
  it("counts sends and people, and credits a reply to the last email's template", () => {
    const s = templateStats([send(1, "e1", T), send(2, "e2", T), reply(3, "e1"), send(4, "e1", T)]);
    expect(s).toEqual([{ templateId: T, sent: 3, people: 2, replied: 1 }]);
  });
  it("a later email from another template, or with none, takes the credit away", () => {
    expect(templateStats([send(1, "e1", T), send(2, "e1", U), reply(3, "e1")])).toEqual([
      { templateId: T, sent: 1, people: 1, replied: 0 },
      { templateId: U, sent: 1, people: 1, replied: 1 },
    ].sort((a, b) => b.sent - a.sent || a.templateId.localeCompare(b.templateId)));
    expect(templateStats([send(1, "e1", T), send(2, "e1", null), reply(3, "e1")])).toEqual([{ templateId: T, sent: 1, people: 1, replied: 0 }]);
  });
  it("a call step in between keeps the credit; a reply before any email credits nothing; order of input doesn't matter", () => {
    expect(templateStats([reply(3, "e1"), send(1, "e1", T), send(2, "e1", null, false)])).toEqual([{ templateId: T, sent: 1, people: 1, replied: 1 }]);
    expect(templateStats([reply(1, "e1"), send(2, "e1", T)])).toEqual([{ templateId: T, sent: 1, people: 1, replied: 0 }]);
  });
  it("two replies from one person count once; most-sent first", () => {
    const s = templateStats([send(1, "e1", U), reply(2, "e1"), reply(3, "e1"), send(4, "e2", T), send(5, "e3", T)]);
    expect(s.map((x) => [x.templateId, x.sent, x.replied])).toEqual([[T, 2, 0], [U, 1, 1]]);
  });
});
