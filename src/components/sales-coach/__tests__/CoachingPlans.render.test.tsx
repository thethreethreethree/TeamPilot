// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CoachingPlans, progressWords } from "../CoachingPlans";

/**
 * C-ENAB-40 (0509). Pinned: a rep sees their open plan, who set it and what their calls show; a rep with none sees
 * nothing; a manager sees their team's plans, saves one for a rep and ends one; a failed read says so.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const P = { id: "p1", repId: "r1", repName: "Ana", authorName: "Mo", goal: "Ask for the sale on every call", elementId: "intro.who", elementLabel: "Who and what", dueOn: "2026-12-31", createdAt: "2026-12-01T00:00:00Z", endedAt: null,
  progress: { before: { graded: 4, misses: 3, partials: 0, rate: 0.75 }, since: { graded: 3, misses: 0, partials: 0, rate: 0 }, trend: "better" } };
const stub = (plans: unknown[] | null, posts: Array<Record<string, unknown>> = []) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true })); }
    if (u.includes("/coaching-plans")) return plans === null ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ available: true, plans }));
    if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
    if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
    return new Response("{}");
  }));

describe("CoachingPlans", () => {
  it("a rep sees their plan, who set it, and what the calls show", async () => {
    stub([P]);
    render(<CoachingPlans manager={false} />);
    expect(await screen.findByText("Ask for the sale on every call")).toBeTruthy();
    expect(screen.getByText(/from Mo/)).toBeTruthy();
    expect(screen.getByText("Better on “Who and what”: missed on 3 of 4 scored calls before it, missed on 0 of 3 scored calls since.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "End plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save plan" })).toBeNull();
  });
  it("a rep with no plan sees nothing; a failed read is said", async () => {
    stub([]);
    const { container } = render(<CoachingPlans manager={false} />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
    cleanup();
    stub(null);
    render(<CoachingPlans manager={false} />);
    expect(await screen.findByText(/Couldn.t load coaching plans/)).toBeTruthy();
  });
  it("a manager saves a plan for a rep and ends one", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([P], posts);
    render(<CoachingPlans manager />);
    expect(await screen.findByText("Ana", { selector: "span" })).toBeTruthy();
    await screen.findByRole("option", { name: "Who and what" });
    fireEvent.change(screen.getByLabelText("Rep for the plan"), { target: { value: "r1" } });
    fireEvent.change(screen.getByLabelText("Rubric item the plan works on"), { target: { value: "intro.who" } });
    fireEvent.change(screen.getByLabelText("Plan goal"), { target: { value: "Say who you are first" } });
    fireEvent.change(screen.getByLabelText("Plan due day"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ repId: "r1", goal: "Say who you are first", elementId: "intro.who", dueOn: "2026-12-31" }));
    fireEvent.click(screen.getByRole("button", { name: "End plan" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ end: "p1" }));
  });
  it("a manager whose team list fails is told, not shown an empty picker", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("/coaching-plans") ? new Response(JSON.stringify({ available: true, plans: [] })) : new Response("{}", { status: 500 })));
    render(<CoachingPlans manager />);
    expect(await screen.findByText(/Couldn.t load your team or the rubric items/)).toBeTruthy();
  });
  it("too few calls since is said, never shown as no change", () => {
    expect(progressWords({ before: { graded: 4, misses: 3, partials: 0, rate: 0.75 }, since: null, trend: null }, "X")).toBe("“X”: not enough scored calls since it started to tell yet (3 are needed); before it, missed on 3 of 4 scored calls.");
  });
});

/**
 * 2026-12-24 sweep: saving or ending a plan when no answer comes back. "Couldn't reach the server. Try again." made a
 * second plan for the rep when the first had been saved. It now says the plan may have been saved, reads the list
 * again and keeps the form; a gateway failure with no sentence is the same; a signed-out refusal says so.
 */
describe("CoachingPlans: a save with no answer", () => {
  const serve = (post: "drop" | Response) => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") { if (post === "drop") throw new TypeError("Failed to fetch"); return post; }
      if (u.includes("/coaching-plans")) { reads += 1; return new Response(JSON.stringify({ available: true, plans: [P] })); }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    return () => reads;
  };
  const save = async () => {
    render(<CoachingPlans manager />);
    await screen.findByRole("option", { name: "Who and what" });
    await screen.findByRole("option", { name: "Ana" });
    fireEvent.change(screen.getByLabelText("Rep for the plan"), { target: { value: "r1" } });
    fireEvent.change(screen.getByLabelText("Plan goal"), { target: { value: "Say who you are first" } });
    fireEvent.change(screen.getByLabelText("Plan due day"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
  };
  it("no answer says the plan may have been saved, reads the list again and keeps the form", async () => {
    const reads = serve("drop");
    await save();
    expect(await screen.findByText("The server did not answer, and this plan is not in the plans read again, so it was probably not saved. Press Save plan again anyway to save it.")).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
    expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("Say who you are first");
  });
  it("a gateway failure with no sentence reads the same way", async () => {
    const reads = serve(new Response("<html>504</html>", { status: 504 }));
    await save();
    expect(await screen.findByText(/this plan is not in the plans read again/)).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
  });
  it("the route's sentence is shown; signed out reads the shared sentence", async () => {
    serve(new Response(JSON.stringify({ error: "That rep isn't on your team." }), { status: 403 }));
    await save();
    expect(await screen.findByText("That rep isn't on your team.")).toBeTruthy();
    cleanup();
    serve(new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    await save();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
  // Round 36: the same button stayed live with the same plan, so one more press gave the rep the plan twice.
  // Supervisor round 37: a second press is a deliberate "Save plan again anyway", never stuck until the plan changes.
  it("no answer turns Save plan into Save plan again anyway while the form holds the plan sent; a change brings Save plan back", async () => {
    serve("drop");
    await save();
    await screen.findByText(/not in the plans read again/);
    expect(screen.queryByRole("button", { name: "Save plan" })).toBeNull();
    const again = screen.getByRole("button", { name: "Save plan again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Plan goal"), { target: { value: "Say who you are first, then why" } });
    expect(screen.getByRole("button", { name: "Save plan" })).toBeTruthy();
    expect(screen.queryByText(/not in the plans read again/)).toBeNull();
  });
  it("Save plan again anyway sends the same plan", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      if (u.includes("/coaching-plans")) return new Response(JSON.stringify({ available: true, plans: [P] }));
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    fireEvent.click(await screen.findByRole("button", { name: "Save plan again anyway" }));
    await waitFor(() => expect(posts).toBe(2));
  });
  // Supervisor round 37, broken 1: the reason for the hold lived in the message line, which End plan cleared.
  it("the hold's reason stays after End plan clears the message line", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        posts += 1;
        if (posts === 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.includes("/coaching-plans")) return new Response(JSON.stringify({ available: true, plans: [P] }));
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    await screen.findByText(/not in the plans read again/);
    fireEvent.click(screen.getByRole("button", { name: "End plan" }));
    expect(await screen.findByText(/Ended the plan for/)).toBeTruthy();
    expect(screen.getByText(/not in the plans read again/)).toBeTruthy();
  });
  // Cross-exam round 37, D9: with the plans never loaded, the count before the save was 0, so an older plan with the
  // same goal read as this save landing.
  it("plans that never loaded: a matching plan in the re-read is not taken as this save", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (u.includes("/coaching-plans")) {
        reads += 1;
        if (reads === 1) return new Response("{}", { status: 500 });
        // No readable creation time: the list alone cannot say (sweep 2026-12-25: a readable time decides it).
        const older = { ...P, id: "p-old", goal: "Say who you are first", progress: null, elementId: null, createdAt: "" };
        return new Response(JSON.stringify({ available: true, plans: [older] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    expect(await screen.findByText(/a matching plan shows above, which may be this press or an earlier one/)).toBeTruthy();
    expect(screen.queryByText("Plan saved — the rep sees it on their Training page.")).toBeNull();
    expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("Say who you are first");
  });
  // Sweep 2026-12-25: with the plans never loaded, the matching plan's creation time decides it.
  it.each([
    ["made before the press: an earlier one", "2026-12-01T00:00:00Z", "older"],
    ["made since the press: it was saved", "NOW", "saved"],
  ])("plans that never loaded, the matching plan was %s", async (_l, createdAt, outcome) => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (u.includes("/coaching-plans")) {
        reads += 1;
        if (reads === 1) return new Response("{}", { status: 500 });
        const match = { ...P, id: "p-m", goal: "Say who you are first", progress: null, elementId: null, createdAt: createdAt === "NOW" ? new Date().toISOString() : createdAt };
        return new Response(JSON.stringify({ available: true, plans: [match] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    if (outcome === "older") {
      expect(await screen.findByText(/but it was made before this press, so it is an earlier one and this press probably did not save/)).toBeTruthy();
      expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("Say who you are first");
      expect(screen.getByRole("button", { name: "Save plan again anyway" })).toBeTruthy();
    } else {
      expect(await screen.findByText("Plan saved — the rep sees it on their Training page.")).toBeTruthy();
      expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("");
    }
  });
  // Cross-exam round 39, D6: a failed re-read offered Save plan again anyway; now it waits and Try again reads in place.
  it("a failed re-read keeps Save plan waiting; Try again reads in place and then offers again anyway", async () => {
    let reads = 0;
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      if (u.includes("/coaching-plans")) {
        reads += 1;
        if (reads === 2) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ available: true, plans: [P] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    expect(await screen.findByText(/Save plan waits, because pressing it again would give the rep a second one if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save plan again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Save plan" }) as HTMLButtonElement).disabled).toBe(true);
    const tries = screen.getAllByRole("button", { name: "Try again" });
    fireEvent.click(tries[tries.length - 1]!);
    expect(await screen.findByText(/this plan is not in the plans read again, so it was probably not saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Save plan again anyway" }) as HTMLButtonElement).disabled).toBe(false));
    expect(posts).toBe(1);
  });
  // Review round 41, CP3: the list's own Try again (Couldn't load coaching plans) settles a plan waiting on it.
  it("the plans list's Try again settles a plan waiting on a failed read", async () => {
    let reads = 0;
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      if (u.includes("/coaching-plans")) {
        reads += 1;
        if (reads === 2) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ available: true, plans: [P] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    await screen.findByText(/Save plan waits/);
    const listLine = screen.getByText(/Couldn.t load coaching plans\./).closest("[role=alert]") as HTMLElement;
    fireEvent.click(listLine.querySelector("button")!);
    expect(await screen.findByText(/this plan is not in the plans read again, so it was probably not saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Save plan again anyway" }) as HTMLButtonElement).disabled).toBe(false));
    expect(posts).toBe(1);
  });

  it("plans that never loaded and a re-read with no match: Save plan again anyway normally (cross-exam round 39, D6)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (u.includes("/coaching-plans")) {
        reads += 1;
        if (reads === 1) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ available: true, plans: [P] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    expect(await screen.findByText(/so it was probably not saved/)).toBeTruthy();
  });
  it("a re-read that shows the new plan means it was saved: the form empties", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (u.includes("/coaching-plans")) {
        reads += 1;
        const made = { ...P, id: "p2", goal: "Say who you are first", progress: null, elementId: null };
        return new Response(JSON.stringify({ available: true, plans: reads === 1 ? [P] : [P, made] }));
      }
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    expect(await screen.findByText("Plan saved — the rep sees it on their Training page.")).toBeTruthy();
    expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("");
  });
  it("a success keeps a plan started while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") return new Promise<Response>((r) => (answer = r));
      if (u.includes("/coaching-plans")) return new Response(JSON.stringify({ available: true, plans: [P] }));
      if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
      if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
      return new Response("{}");
    }));
    await save();
    fireEvent.change(screen.getByLabelText("Plan goal"), { target: { value: "Next: ask for the sale" } });
    answer(new Response(JSON.stringify({ ok: true })));
    expect(await screen.findByText("Plan saved — the rep sees it on their Training page.")).toBeTruthy();
    expect((screen.getByLabelText("Plan goal") as HTMLTextAreaElement).value).toBe("Next: ask for the sale");
  });
  it("ending a plan with no answer says it may have been ended and reads the list again", async () => {
    const reads = serve("drop");
    render(<CoachingPlans manager />);
    fireEvent.click(await screen.findByRole("button", { name: "End plan" }));
    expect(await screen.findByText("The server did not answer, so the plan for Ana may have been ended. Check the plans above before ending it again.")).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
  });
});
