// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { hasUnsentTyping, trackTyping } from "../unsentTyping";

/**
 * What counts as typed and not sent, read before a sign-in redirect or an update reload (supervisor and cross-exam
 * round 19). Driven with real DOM events, the way a person's typing reaches the tracker.
 */
let stop: () => void = () => {};
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});
const typeIn = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const choose = (el: HTMLSelectElement, v: string) => {
  el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  el.value = v;
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
const get = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;

describe("unsentTyping", () => {
  it("a reply typed in a text area counts until it is cleared", () => {
    stop = trackTyping();
    document.body.innerHTML = `<textarea id="r"></textarea>`;
    typeIn(get<HTMLTextAreaElement>("r"), "On its way");
    expect(hasUnsentTyping()).toBe(true);
    get<HTMLTextAreaElement>("r").value = "";
    expect(hasUnsentTyping()).toBe(false);
  });

  // Supervisor round 20: a send that fails puts the words back with no input event. Before, submitting dropped the box,
  // so the words put back were not protected from an ended sign-in or an update reload.
  it("a submitted form whose send failed and put the words back still counts", () => {
    stop = trackTyping();
    document.body.innerHTML = `<form id="f"><textarea id="msg"></textarea></form>`;
    const box = get<HTMLTextAreaElement>("msg");
    typeIn(box, "Can we move the call to Friday?");
    get<HTMLFormElement>("f").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    box.value = "";
    expect(hasUnsentTyping()).toBe(false);
    box.value = "Can we move the call to Friday?";
    expect(hasUnsentTyping()).toBe(true);
  });

  it("a submitted form whose send worked and cleared the box lets the page go, and a box outside it still counts", () => {
    stop = trackTyping();
    document.body.innerHTML = `<form id="f"><input id="name" type="text"></form><textarea id="other"></textarea>`;
    typeIn(get<HTMLInputElement>("name"), "Acme Gates");
    get<HTMLFormElement>("f").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    get<HTMLInputElement>("name").value = "";
    expect(hasUnsentTyping()).toBe(false);
    typeIn(get<HTMLTextAreaElement>("other"), "Note");
    expect(hasUnsentTyping()).toBe(true);
  });

  it("a box the app filled, edited and put back, does not count", () => {
    stop = trackTyping();
    document.body.innerHTML = `<input id="name" type="text" value="Acme">`;
    const box = get<HTMLInputElement>("name");
    typeIn(box, "Acme Gates");
    expect(hasUnsentTyping()).toBe(true);
    box.value = "Acme";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    expect(hasUnsentTyping()).toBe(false);
  });

  it("a date or time picker does not count", () => {
    stop = trackTyping();
    document.body.innerHTML = `<input id="d" type="date"><input id="t" type="time"><input id="dt" type="datetime-local"><input id="mo" type="month"><input id="wk" type="week">`;
    typeIn(get<HTMLInputElement>("d"), "2026-12-24");
    typeIn(get<HTMLInputElement>("t"), "10:30");
    typeIn(get<HTMLInputElement>("dt"), "2026-12-24T10:30");
    typeIn(get<HTMLInputElement>("mo"), "2026-12");
    typeIn(get<HTMLInputElement>("wk"), "2026-W52");
    expect(get<HTMLInputElement>("mo").value).toBe("2026-12");
    expect(get<HTMLInputElement>("wk").value).toBe("2026-W52");
    expect(hasUnsentTyping()).toBe(false);
  });

  it("a list that sorts or groups the page does not count; a data-entry list outside a form does", () => {
    stop = trackTyping();
    document.body.innerHTML = `
      <select id="s" aria-label="Sort deals"><option value="a">A</option><option value="b">B</option></select>
      <select id="g" aria-label="Group by"><option value="a">A</option><option value="b">B</option></select>
      <select id="acct" aria-label="Expense account"><option value="a">A</option><option value="b">B</option></select>`;
    choose(get<HTMLSelectElement>("s"), "b");
    choose(get<HTMLSelectElement>("g"), "b");
    expect(hasUnsentTyping()).toBe(false);
    choose(get<HTMLSelectElement>("acct"), "b");
    expect(hasUnsentTyping()).toBe(true);
  });

  it("search boxes and anything marked data-unsent=ignore do not count", () => {
    stop = trackTyping();
    document.body.innerHTML = `
      <input id="q" type="search"><input id="f" placeholder="Filter conversations">
      <div data-unsent="ignore"><textarea id="x"></textarea></div>`;
    typeIn(get<HTMLInputElement>("q"), "acme");
    typeIn(get<HTMLInputElement>("f"), "open");
    typeIn(get<HTMLTextAreaElement>("x"), "scratch");
    expect(hasUnsentTyping()).toBe(false);
  });

  // Mutation survivor M13 (cross-exam round 22): the remote-sales "Find a moment" search is a <section> labelled by
  // what it finds, and its box has no search type or role, so only the region rule lets the page go.
  it("a box inside a section labelled as a search does not count; the same box in a plain section does", () => {
    stop = trackTyping();
    document.body.innerHTML =
      `<section aria-label="Find a moment"><input id="q" placeholder="e.g. closing" /></section>` +
      `<section aria-label="Notes"><input id="n" /></section>`;
    typeIn(get<HTMLInputElement>("q"), "pricing objection");
    expect(hasUnsentTyping()).toBe(false);
    typeIn(get<HTMLInputElement>("n"), "call back Friday");
    expect(hasUnsentTyping()).toBe(true);
  });
});
