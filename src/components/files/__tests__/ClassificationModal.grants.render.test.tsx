// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Who can access a file (review 2026-12-17): a failed read of the current grants used to look like "nobody", so a
 * click on someone who had access sent a second grant; and a double click sent grant then revoke, which could land
 * out of order. Toggles now wait for the read and run one at a time per person.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));

import { ClassificationModal } from "../ClassificationModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const modal = () =>
  render(
    <ClassificationModal open onClose={() => {}} fileId="f1" initial={{ title: "Plan", accessRole: "specific_people" }}
      departments={[]} tasks={[]} teamMembers={[{ id: "p1", fullName: "Ana" }]} onSaved={() => {}} casualRemaining={5} />,
  );

describe("File access — specific people", () => {
  it("a failed read of who has access says so and allows no change", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", f);
    modal();
    expect(await screen.findByText(/Couldn.t load who already has access/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ana" })).toBeNull();
  });

  it("a double click sends one change", async () => {
    let release: () => void = () => {};
    const writes: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST" || init?.method === "DELETE") {
        writes.push(`${init.method} ${u}`);
        await new Promise<void>((r) => { release = r; });
        return new Response("{}", { status: 200 });
      }
      return new Response(JSON.stringify({ grants: [] }), { status: 200 });
    }));
    modal();
    const ana = await screen.findByRole("button", { name: "Ana" });
    await waitFor(() => expect((ana as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(ana);
    fireEvent.click(ana);
    await waitFor(() => expect(writes.length).toBe(1));
    release();
    await waitFor(() => expect((ana as HTMLButtonElement).disabled).toBe(false));
    expect(writes).toEqual(["POST /api/files/f1/access"]);
    expect(ana.getAttribute("aria-pressed")).toBe("true");
  });

  it("someone who already has access is revoked, not granted again", async () => {
    const writes: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method) { writes.push(init.method); return new Response("{}", { status: 200 }); }
      return new Response(JSON.stringify({ grants: [{ profile_id: "p1" }] }), { status: 200 });
    }));
    modal();
    const ana = await screen.findByRole("button", { name: "Ana" });
    await waitFor(() => expect(ana.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(ana);
    await waitFor(() => expect(writes).toEqual(["DELETE"]));
  });
});
