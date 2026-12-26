// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * My fields on a deal (C-DEAL-63), every state: loading; a failed read held behind Try again, which only reads; a field
 * added and a value saved; a refusal said with role="alert"; a press with no answer held until a read shows whether it
 * landed — "… again anyway" only after a read that worked shows it didn't, and it sends the SAME key; a failed check
 * keeps every button held behind Try again, whose second failure says so; a typed value survives a re-read.
 */
import { DealMyFields } from "../DealMyFields";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Mode = "ok" | "refused" | "drop" | "drop-landed";
function mount(opts: { post?: Mode; getFails?: number; keyCheck?: Array<"yes" | "no" | "fail">; fields?: unknown[]; values?: unknown[]; postWait?: Promise<void> } = {}) {
  const st = {
    gets: 0, posts: [] as Array<Record<string, unknown>>, keyChecks: 0,
    getFails: opts.getFails ?? 0,
    listId: opts.fields?.length ? 1 : (null as number | null),
    fields: (opts.fields ?? []) as Array<Record<string, unknown>>,
    values: (opts.values ?? []) as unknown[],
    keyCheck: [...(opts.keyCheck ?? [])],
  };
  vi.stubGlobal("crypto", { randomUUID: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-00000000000${++n}`; })() });
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as Record<string, unknown>;
      st.posts.push(b);
      if (opts.postWait) await opts.postWait;
      if (opts.post === "refused") return new Response(JSON.stringify({ error: "Give a real date." }), { status: 400 });
      if (opts.post !== "drop") {
        if (b.action === "add") { st.listId = (st.listId ?? 0) + 1; st.fields = [...st.fields, { id: `p${String(b.key).replace(/-/g, "").slice(0, 31)}`, name: b.name, type: b.type }]; }
        if (b.action === "write") st.values = [{ fieldId: b.fieldId, value: typeof b.value === "number" ? { number: b.value } : typeof b.value === "boolean" ? { yes: b.value } : { text: b.value }, at: "t" }];
      }
      if (opts.post === "drop" || opts.post === "drop-landed") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }));
    }
    if (String(u).includes("?key=")) {
      st.keyChecks += 1;
      const next = st.keyCheck.shift() ?? "no";
      if (next === "fail") return new Response(JSON.stringify({ error: "Couldn't check whether that saved." }), { status: 500 });
      return new Response(JSON.stringify({ landed: next === "yes" }));
    }
    st.gets += 1;
    if (st.getFails > 0) { st.getFails -= 1; return new Response(JSON.stringify({ error: "Couldn't load your fields." }), { status: 500 }); }
    return new Response(JSON.stringify({ available: true, listId: st.listId, fields: st.fields, values: st.values }));
  }));
  render(<DealMyFields dealId="d1" />);
  return st;
}
const addBtn = () => screen.getByRole("button", { name: /Add field/ }) as HTMLButtonElement;

describe("My fields on a deal", () => {
  it("a value typed while a save is out is kept when that save lands", async () => {
    let release!: () => void;
    const postWait = new Promise<void>((r) => { release = r; });
    mount({ post: "ok", postWait, fields: [{ id: "f1", name: "Champion", type: "text" }] });
    const input = (await screen.findByLabelText("Champion (text)")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Betty" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    fireEvent.change(input, { target: { value: "Betty Ross" } });
    await act(async () => { release(); await postWait; });
    await screen.findByRole("status");
    expect((screen.getByLabelText("Champion (text)") as HTMLInputElement).value).toBe("Betty Ross");
  });

  it("says it is loading, then that there are no fields, and that only you see them", async () => {
    mount();
    expect(screen.getByText(/Loading your fields/)).toBeTruthy();
    await screen.findByText(/No fields yet/);
    const promise = screen.getByText(/Only you see these/).textContent ?? "";
    // A customer data copy includes a matching text value, so the panel never promises "not exports" (review round 46).
    expect(promise).not.toMatch(/export/i);
    expect(promise).toContain("If an admin makes a copy of a customer's data for that customer, a value you typed here that names them is in it; the names of your fields are not.");
    expect(addBtn().disabled).toBe(true);
  });

  it("a failed read is held behind Try again, which only reads", async () => {
    const st = mount({ getFails: 1 });
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(/Couldn't load your own fields/);
    expect(screen.queryByRole("button", { name: /Add field/ })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByText(/No fields yet/);
    expect(st.posts).toEqual([]);
  });

  it("adds a field and saves a value, each said once", async () => {
    const st = mount({ post: "ok" });
    await screen.findByText(/No fields yet/);
    fireEvent.change(screen.getByLabelText("New field name"), { target: { value: "Champion" } });
    await act(async () => { fireEvent.click(addBtn()); });
    expect((await screen.findByRole("status")).textContent).toBe("Field added.");
    expect((screen.getByLabelText("New field name") as HTMLInputElement).value).toBe("");
    expect(st.posts[0]).toMatchObject({ action: "add", base: null, name: "Champion", type: "text" });
    fireEvent.change(screen.getByLabelText("Champion (text)"), { target: { value: "Betty" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect((await screen.findByRole("status")).textContent).toBe("Saved.");
    expect(st.posts[1]).toMatchObject({ action: "write", value: "Betty" });
  });

  it("a refusal is said with role=alert and the typed value stays", async () => {
    mount({ post: "refused", fields: [{ id: "f1", name: "When", type: "text" }] });
    await screen.findByLabelText("When (text)");
    fireEvent.change(screen.getByLabelText("When (text)"), { target: { value: "soon" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect((await screen.findByRole("alert")).textContent).toBe("Give a real date.");
    expect((screen.getByLabelText("When (text)") as HTMLInputElement).value).toBe("soon");
  });

  it("no answer: held until a read shows it did not land; then the SAME press is sent again", async () => {
    const st = mount({ post: "drop", keyCheck: ["no"] });
    await screen.findByText(/No fields yet/);
    fireEvent.change(screen.getByLabelText("New field name"), { target: { value: "Champion" } });
    await act(async () => { fireEvent.click(addBtn()); });
    await screen.findByText(/a check just now shows it was not saved/);
    expect(st.keyChecks).toBe(1);
    const again = screen.getByRole("button", { name: /Add field again anyway/ }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    await act(async () => { fireEvent.click(again); });
    expect(st.posts).toHaveLength(2);
    expect(st.posts[1]!.key).toBe(st.posts[0]!.key);
    // What was typed is still there.
    expect((screen.getByLabelText("New field name") as HTMLInputElement).value).toBe("Champion");
  });

  it("no answer, and the read shows it landed: said, never offered again", async () => {
    const st = mount({ post: "drop-landed", keyCheck: ["yes"] });
    await screen.findByText(/No fields yet/);
    fireEvent.change(screen.getByLabelText("New field name"), { target: { value: "Champion" } });
    await act(async () => { fireEvent.click(addBtn()); });
    expect((await screen.findByRole("status")).textContent).toMatch(/It did go through. Field added./);
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect(st.posts).toHaveLength(1);
  });

  it("a check that fails keeps every button held behind Try again, which only reads and says a second failure", async () => {
    const st = mount({ post: "drop", keyCheck: ["fail", "fail", "no"], fields: [{ id: "f1", name: "Note", type: "text" }] });
    await screen.findByLabelText("Note (text)");
    fireEvent.change(screen.getByLabelText("Note (text)"), { target: { value: "x" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    const line = await screen.findByText(/it could not be checked/);
    // The resend carries the same key and is refused as already saved, so the line never says it could save twice
    // (review round 46).
    expect(line.textContent).toContain("Try again only checks; nothing is saved twice.");
    expect(line.textContent).not.toMatch(/save it twice/);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    expect(st.posts).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: /Save again anyway/ })).toBeTruthy();
    expect(st.posts).toHaveLength(1);
  });

  // Review round 47: "1,000" saves 1000 and reads back "1000"; it counts as saved, so Save does not light up again.
  it("a number typed with a comma counts as saved once it lands, so Save is not offered again", async () => {
    const st = mount({ post: "ok", fields: [{ id: "f1", name: "Seats", type: "number" }] });
    const input = (await screen.findByLabelText("Seats (number)")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: " 1,000 " } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect((await screen.findByRole("status")).textContent).toBe("Saved.");
    expect(st.posts[0]).toMatchObject({ action: "write", fieldId: "f1", value: 1000 });
    expect((screen.getByLabelText("Seats (number)") as HTMLInputElement).value).toBe("1000");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    // Typing the saved number another way is not a change either.
    fireEvent.change(screen.getByLabelText("Seats (number)"), { target: { value: "1,000" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Seats (number)"), { target: { value: "1,001" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a number typed with a comma and held after no answer is sent again with the SAME key", async () => {
    const st = mount({ post: "drop", keyCheck: ["no"], fields: [{ id: "f1", name: "Seats", type: "number" }] });
    fireEvent.change(await screen.findByLabelText("Seats (number)"), { target: { value: "1,000" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    const again = (await screen.findByRole("button", { name: "Save again anyway" })) as HTMLButtonElement;
    await act(async () => { fireEvent.click(again); });
    expect(st.posts).toHaveLength(2);
    expect(st.posts[1]!.key).toBe(st.posts[0]!.key);
  });

  it("a number held after no answer that the read shows landed lets the typed value go", async () => {
    mount({ post: "drop-landed", keyCheck: ["yes"], fields: [{ id: "f1", name: "Seats", type: "number" }] });
    fireEvent.change(await screen.findByLabelText("Seats (number)"), { target: { value: "2,500" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect((await screen.findByRole("status")).textContent).toMatch(/It did go through. Saved./);
    expect((screen.getByLabelText("Seats (number)") as HTMLInputElement).value).toBe("2500");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a typed value survives a re-read", async () => {
    mount({ post: "ok", fields: [{ id: "f1", name: "Note", type: "text" }, { id: "f2", name: "Other", type: "text" }] });
    await screen.findByLabelText("Note (text)");
    fireEvent.change(screen.getByLabelText("Note (text)"), { target: { value: "typed" } });
    fireEvent.change(screen.getByLabelText("Other (text)"), { target: { value: "saved one" } });
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Save" })[1]!); });
    await screen.findByText("Saved.");
    expect((screen.getByLabelText("Note (text)") as HTMLInputElement).value).toBe("typed");
  });
});
