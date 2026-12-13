// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EngageTemplates } from "../EngageTemplates";

/** Engage → Templates (0466): list, make one with a merge field, share only for managers, edit only your own. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = [
  { id: "t1", kind: "template", name: "After demo", subject: "Next steps", body: "Hi {first_name}", isCompany: true, mine: false, updatedAt: "2026-12-12T00:00:00Z" },
  { id: "t2", kind: "snippet", name: "Sign-off", subject: null, body: "Thanks", isCompany: false, mine: true, updatedAt: "2026-12-12T00:00:00Z" },
];
function serve() {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, id: "new" }));
    }
    return new Response(JSON.stringify({ templates: T }));
  }));
  return posts;
}

describe("EngageTemplates", () => {
  it("lists templates and snippets; a rep edits only their own and can't share", async () => {
    const posts = serve();
    render(<EngageTemplates isManager={false} />);
    expect(await screen.findByText("After demo")).toBeTruthy();
    expect(screen.getByText("Company")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "New template" }));
    expect(screen.queryByText(/Share with the whole company/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Check-in" } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Quick check-in" } });
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Hi " } });
    fireEvent.click(screen.getByRole("button", { name: "First name" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts[0]).toEqual({ action: "save", kind: "template", name: "Check-in", subject: "Quick check-in", body: "Hi {first_name}", isCompany: false }));
  });
  it("a manager may share a new one and edit a company template", async () => {
    serve();
    render(<EngageTemplates isManager />);
    expect(await screen.findByText("After demo")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "New snippet" }));
    expect(screen.getByText(/Share with the whole company/)).toBeTruthy();
    expect(screen.queryByLabelText("Subject")).toBeNull();
  });
  it("0475: a call script has a 'who it's for' and no subject, and is listed with its persona", async () => {
    const posts = serve();
    T.push({ id: "s1", kind: "script", name: "Ops discovery", subject: null, body: "Ask about shifts", persona: "VP Operations", isCompany: false, mine: true, updatedAt: "2026-12-13T00:00:00Z" } as (typeof T)[number]);
    try {
      render(<EngageTemplates isManager={false} />);
      expect(await screen.findByText("Ops discovery")).toBeTruthy();
      expect(screen.getByText("For VP Operations")).toBeTruthy();
      expect(screen.getByRole("region", { name: "Call scripts" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "New call script" }));
      expect(screen.queryByLabelText("Subject")).toBeNull();
      fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Finance" } });
      fireEvent.change(screen.getByLabelText("Who it's for"), { target: { value: "CFO" } });
      fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Talk money" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(posts[0]).toEqual({ action: "save", kind: "script", name: "Finance", persona: "CFO", body: "Talk money", isCompany: false }));
    } finally {
      T.pop();
    }
  });
  it("a failed read is said, not an empty library", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<EngageTemplates isManager={false} />);
    expect(await screen.findByText(/Couldn.t load the templates/)).toBeTruthy();
  });
});
