// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Custom redaction terms panel (0474; Gong C-SEC-15). Pinned: an admin edits the list one per line and Save opens only
 * on a change; what's saved is the server's cleaned list; a refusal is said and nothing changes; a rep sees how many
 * terms there are, never the list, and no editor.
 */
import { CustomRedactionPanel } from "../CustomRedactionPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

describe("CustomRedactionPanel", () => {
  it("an admin edits and saves the list; the cleaned list comes back", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const b = JSON.parse(init.body!) as { terms: string };
        posts.push(b);
        if (b.terms.includes("*")) return ok({ error: "“a*b” can hold only letters, digits, spaces and ' & . -" }, 400);
        return ok({ ok: true, terms: ["Project Falcon", "Acme"] });
      }
      return ok({ healthDetails: false, canEdit: true, termCount: 1, terms: ["Project Falcon"] });
    }));
    render(<CustomRedactionPanel />);
    const box = (await screen.findByLabelText("Terms to remove, one per line")) as HTMLTextAreaElement;
    expect(box.value).toBe("Project Falcon");
    const save = () => screen.getByRole("button", { name: "Save terms" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true); // nothing changed
    fireEvent.change(box, { target: { value: "Project Falcon\na*b" } });
    fireEvent.click(save());
    expect(await screen.findByText(/can hold only letters/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "Project  Falcon\n\nAcme" } });
    expect(screen.getByText("2 of 100")).toBeTruthy();
    fireEvent.click(save());
    await screen.findByText("Saved 2 terms. Lines stored from within a minute lose them.");
    expect(posts.at(-1)).toEqual({ terms: "Project  Falcon\n\nAcme" });
    await waitFor(() => expect(box.value).toBe("Project Falcon\nAcme"));
  });

  it("a rep sees how many, never the list", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok({ healthDetails: false, canEdit: false, termCount: 3 })));
    render(<CustomRedactionPanel />);
    expect(await screen.findByText(/3 custom terms are removed from new transcript lines\. Only a company admin can see or change the list\./)).toBeTruthy();
    expect(screen.queryByLabelText("Terms to remove, one per line")).toBeNull();
  });

  it("a failed read is said, with a retry", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok({}, 500)));
    render(<CustomRedactionPanel />);
    expect(await screen.findByText(/Couldn't load this setting/)).toBeTruthy();
  });
});
