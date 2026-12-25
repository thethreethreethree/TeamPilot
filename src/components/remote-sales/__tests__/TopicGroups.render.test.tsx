// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TopicGroups } from "../TopicGroups";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TopicGroups", () => {
  it("renders nothing for someone who can't manage groups", async () => {
    const f = vi.fn(() => json({ canManage: false, groups: [] }));
    vi.stubGlobal("fetch", f);
    const { container } = render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe("");
  });
  it("suggest → untick a topic → accept saves only the kept topics, keeps the other suggestion, and recounts", async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    let groups: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (url.endsWith("/suggest")) return json({ offered: 5, suggestions: [{ name: "Price", members: ["pricing", "monthly price", "price increase"], counts: [54, 10, 14] }, { name: "TV", members: ["hbo", "hbo add-on"], counts: [21, 13] }] });
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(init.body!) });
        groups = [{ id: "g1", name: "Price", members: ["pricing", "monthly price"], source: "ai_suggested" }];
        return json({ group: { id: "g1" } });
      }
      return json({ canManage: true, groups });
    }));
    const changed = vi.fn();
    render(<TopicGroups module="remote_sales" onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: /Suggest groups/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /price increase/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Accept" })[0]!);
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(posts).toEqual([{ url: "/api/coach/remote/market/topic-groups", body: { module: "remote_sales", name: "Price", members: ["pricing", "monthly price"], source: "ai_suggested" } }]);
    expect(await screen.findByText("= pricing, monthly price")).toBeTruthy();
    expect(screen.getByDisplayValue("TV")).toBeTruthy(); // the other suggestion is still there
  });
  it("accept is off until at least two topics are kept", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.endsWith("/suggest") ? json({ suggestions: [{ name: "TV", members: ["hbo", "hbo add-on"], counts: [21, 13] }] }) : json({ canManage: true, groups: [] }))));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /Suggest groups/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /hbo add-on/ }));
    expect((screen.getByRole("button", { name: "Accept" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Keep at least two topics.")).toBeTruthy();
  });

  it("Make a group: pick topics from the server's list and save as the manager's own", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ group: { id: "g9" } });
      }
      if (url.includes("candidates=1")) return json({ canManage: true, groups: [], candidates: [{ name: "pricing", calls: 54 }, { name: "monthly bill", calls: 13 }, { name: "hbo", calls: 21 }] });
      return json({ canManage: true, groups: [] });
    }));
    const changed = vi.fn();
    render(<TopicGroups module="remote_sales" onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: /Make a group/ }));
    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "What they pay" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: /pricing/ }));
    expect((screen.getByRole("button", { name: "Save group" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /monthly bill/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save group" }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(posts).toEqual([{ module: "remote_sales", name: "What they pay", members: ["pricing", "monthly bill"], source: "manager" }]);
  });
  it("Edit opens the group with its topics ticked and saves as a replacement", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ group: { id: "g2" } });
      }
      if (url.includes("candidates=1")) return json({ candidates: [{ name: "Pricing", calls: 54 }, { name: "monthly price", calls: 10 }, { name: "hbo", calls: 21 }] });
      return json({ canManage: true, groups: [{ id: "g1", name: "Price", members: ["pricing", "monthly prices"], source: "ai_suggested" }] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Price" }));
    expect(((await screen.findByRole("checkbox", { name: /Pricing/ })) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: /monthly price/ }) as HTMLInputElement).checked).toBe(true); // matched by wording
    expect((screen.getByRole("checkbox", { name: /hbo/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: /hbo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save group" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ module: "remote_sales", name: "Price", members: ["Pricing", "monthly price", "hbo"], source: "manager", replaces: "g1" });
  });
});

describe("TopicGroups: Try again (cross-exam 2026-12-24)", () => {
  it("topics that failed to load read again and the typed group name is kept", async () => {
    let candidateReads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("candidates=1")) {
        candidateReads += 1;
        return candidateReads === 1 ? json({}, 500) : json({ candidates: [{ name: "pricing", calls: 9 }, { name: "monthly price", calls: 4 }] });
      }
      return json({ canManage: true, groups: [] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /Make a group/ }));
    await screen.findByText("Couldn't load the topics.");
    fireEvent.change(screen.getByLabelText(/Group name/), { target: { value: "Price talk" } });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Find a topic")).toBeTruthy();
    expect(candidateReads).toBe(2);
    expect((screen.getByLabelText(/Group name/) as HTMLInputElement).value).toBe("Price talk");
  });

  it("a group list that failed to load reads again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(() => (++reads === 1 ? json({}, 500) : json({ canManage: true, groups: [] }))));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("Couldn't load the topic groups.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Make a group/ })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Couldn't load the topic groups.")).toBeNull());
  });

  it("an older reload that lands after a newer one does not bring back a group just ungrouped (cross-exam 2026-12-24)", async () => {
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    let server = [g("g1", "price"), g("g2", "tv")];
    let reads = 0;
    const held: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") { const id = new URL(url, "http://x").searchParams.get("id"); server = server.filter((x) => x.id !== id); return json({ ok: true }); }
      reads += 1;
      const snapshot = server.slice();
      if (reads === 2) return new Promise((r) => held.push(() => r({ ok: true, status: 200, json: () => Promise.resolve({ canManage: true, groups: snapshot }) })));
      return json({ canManage: true, groups: snapshot });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("tv");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[1]!);
    await waitFor(() => expect(screen.queryByText("tv")).toBeNull());
    held.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("tv")).toBeNull();
  });
  it("an older reload that fails after a newer one landed puts no refresh notice over the newer groups (cross-exam round 5)", async () => {
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    let server = [g("g1", "price"), g("g2", "tv")];
    let reads = 0;
    const held: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") { const id = new URL(url, "http://x").searchParams.get("id"); server = server.filter((x) => x.id !== id); return json({ ok: true }); }
      reads += 1;
      if (reads === 2) return new Promise((r) => held.push(() => r({ ok: false, status: 500, json: () => Promise.resolve({}) })));
      return json({ canManage: true, groups: server.slice() });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("tv");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[1]!);
    await waitFor(() => expect(screen.queryByText("tv")).toBeNull());
    held.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Couldn't refresh the topic groups/)).toBeNull();
  });
  it("a refresh that fails keeps the groups and says they may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") return json({ ok: true });
      reads += 1;
      return reads === 1 ? json({ canManage: true, groups: [{ id: "g1", name: "price", members: ["pricing", "monthly price"], source: "manager" }, { id: "g2", name: "tv", members: ["hbo", "hbo add-on"], source: "manager" }] }) : json({}, 500);
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("tv");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    expect(await screen.findByText(/Couldn't refresh the topic groups\. What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText("tv")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the topic groups.")).toBeNull();
  });

  it.each([
    ["works", "The server did not answer, so the group may have been ungrouped. The list was read again: check it before trying again."],
    ["fails", "The server did not answer, so the group may have been ungrouped, and the list could not be read again. Press Try again to read it, and check it before trying again."],
  ] as const)("ungrouping with no answer and a re-read that %s: the line says which, and the groups shown are the newest read", async (second, line) => {
    let reads = 0;
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      if (reads === 1) return json({ canManage: true, groups: [g("g1", "price"), g("g2", "tv")] });
      if (second === "fails") return Promise.reject(new TypeError("Failed to fetch"));
      return json({ canManage: true, groups: [g("g2", "tv")] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("price");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    // A read that worked informs (status); a read that failed is a failure, announced (sweep 2026-12-25).
    const shown = await screen.findByText((_, el) => (el?.tagName === "P" || el?.getAttribute("role") === "alert") && (el.textContent ?? "").startsWith(line));
    expect(shown.closest("[role]")?.getAttribute("role")).toBe(second === "works" ? "status" : "alert");
    expect(screen.getByText("tv")).toBeTruthy();
    if (second === "works") expect(screen.queryByText("price")).toBeNull();
    else expect(screen.getByText("price")).toBeTruthy();
  });

  it("a refused ungroup is announced as an alert", async () => {
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") return json({ error: "Only a manager can ungroup topics." }, 403);
      return json({ canManage: true, groups: [g("g1", "price")] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ungroup" }));
    expect((await screen.findByText("Only a manager can ungroup topics.")).getAttribute("role")).toBe("alert");
  });

  // Review round 42, TG4: a line about an earlier ungroup no longer stands after the next one worked.
  it("an ungroup that works after one whose read failed leaves no line about the first", async () => {
    let reads = 0;
    let deletes = 0;
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") {
        deletes += 1;
        return deletes === 1 ? Promise.reject(new TypeError("Failed to fetch")) : json({ ok: true });
      }
      reads += 1;
      if (reads === 2) return Promise.reject(new TypeError("Failed to fetch"));
      return json({ canManage: true, groups: reads === 1 ? [g("g1", "price"), g("g2", "tv")] : [g("g1", "price")] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("tv");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[1]!);
    await screen.findByText(/could not be read again\. Press Try again/);
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[1]!);
    await waitFor(() => expect(screen.queryByText("tv")).toBeNull());
    expect(screen.queryByText(/may have been ungrouped/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  // (sweep 2026-12-25) The line said to reload the page, which threw away an open form; Try again reads in place.
  it.each(["works", "fails"] as const)("Try again on an ungroup whose read failed: a read that %s settles or keeps the line", async (third) => {
    let reads = 0;
    const g = (id: string, name: string) => ({ id, name, members: [`${name} a`, `${name} b`], source: "manager" });
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") return Promise.reject(new TypeError("Failed to fetch"));
      if (url.includes("candidates=1")) return json({ candidates: [] });
      reads += 1;
      if (reads === 1) return json({ canManage: true, groups: [g("g1", "price"), g("g2", "tv")] });
      if (reads === 2 || third === "fails") return Promise.reject(new TypeError("Failed to fetch"));
      return json({ canManage: true, groups: [g("g2", "tv")] });
    }));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("price");
    fireEvent.click(screen.getByRole("button", { name: "Make a group" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    await screen.findByText(/could not be read again\. Press Try again/);
    // One Try again: the refresh line says the same and stands aside while this one is on screen.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    expect(screen.queryByText(/Couldn't refresh the topic groups/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    if (third === "works") {
      // Once read, the line informs: a status, no longer an alert (sweep 2026-12-25).
      expect((await screen.findByText("The server did not answer, so the group may have been ungrouped. The list was read again: check it before trying again.")).getAttribute("role")).toBe("status");
      expect(screen.queryByText("price")).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    } else {
      await waitFor(() => expect(reads).toBe(3));
      await waitFor(() => expect(screen.getByRole("button", { name: "Try again" }).hasAttribute("disabled")).toBe(false));
      const line = screen.getByText(/could not be read again\. Press Try again/).closest("[role]") as HTMLElement;
      expect(line.getAttribute("role")).toBe("alert");
      // A Try again that fails again says so (sweep 2026-12-25).
      expect(line.textContent).toMatch(/It still did not load\./);
      expect(screen.getByText("price")).toBeTruthy();
    }
    // The open form was kept throughout.
    expect(screen.getByRole("form", { name: "Make a topic group" })).toBeTruthy();
  });
});
