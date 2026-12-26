// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** Brief templates (F13.2, 0364): run a template on a call; cited answers play from their moment; managers write templates. */
import { CustomBriefs } from "../CustomBriefs";

const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const T = { id: "22222222-2222-4222-8222-222222222222", name: "Discovery", sections: [{ question: "Budget?", instructions: "" }, { question: "Start date?", instructions: "" }] };


import { keepRun as keepRunCx } from "@/lib/http/heldRunStore";
import { markLost as markLostCx, startLostRun as startLostRunCx } from "@/lib/http/lostAnswer";
import { BRIEF_HOLD_SCOPE, briefHoldKey } from "../CustomBriefs";
describe("cx51: two templates each with a stopped run kept", () => {
  it("DEFECT (fails on 4f0d73a51): after a reload, switching to the second template holds it too", async () => {
    const T2 = { ...T, id: "33333333-3333-4333-8333-333333333333", name: "Pricing" };
    keepRunCx(BRIEF_HOLD_SCOPE, briefHoldKey("s1", T.id), markLostCx(startLostRunCx(60), 504));
    keepRunCx(BRIEF_HOLD_SCOPE, briefHoldKey("s1", T2.id), markLostCx(startLostRunCx(60), 504));
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [T, T2] });
      if (init?.method === "POST") { posts += 1; return ok({ error: "This is still being worked on.", building: true }, 409); }
      return ok({ available: true, brief: null });
    }));
    render(<CustomBriefs sessionId="s1" />);
    expect(await screen.findByText(/^This brief stopped before it finished/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Brief template"), { target: { value: T2.id } });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/^This brief stopped before it finished/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Answer from this call/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts).toBe(0);
  });
});
