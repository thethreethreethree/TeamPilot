// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 30: when a department may exist but the list could not be read, the modal said "Close this and
 * open it again", which drops the picked files and does not reload the departments. It now reads the list again in
 * place, from a button, and holds Create for that name until it knows.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));

import { ClassificationModal } from "../ClassificationModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** `post` answers the create; each list read takes the next entry of `lists` ("fail" for a failed read). */
function serve(post: () => Promise<Response>, lists: Array<Array<{ id: string; name: string }> | "fail">) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${u}`);
    if (u === "/api/departments" && method === "POST") return post();
    if (u === "/api/departments") {
      const l = lists.shift() ?? "fail";
      return l === "fail" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ departments: l }));
    }
    return new Response("{}");
  }));
  return calls;
}

function create(name: string) {
  render(
    <ClassificationModal open onClose={() => {}} fileId="f1" initial={{ title: "Plan", accessRole: "everyone" }}
      departments={[]} tasks={[]} teamMembers={[]} onSaved={() => {}} casualRemaining={5} />,
  );
  const input = screen.getByPlaceholderText("+ New department (e.g. Finance)") as HTMLInputElement;
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  return input;
}

const noAnswer = async () => { throw new TypeError("Failed to fetch"); };

describe("ClassificationModal: reading the department list again in place", () => {
  it("a cut-off create with an unreadable list never says to close; the re-read finds and selects it", async () => {
    const calls = serve(async () => new Response('{"department":{"id":"d', { status: 200 }), ["fail", [{ id: "d9", name: "Field Sales" }]]);
    create("Field Sales");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("“Field Sales” was created, but the list could not be read again. Read the list again to pick it.");
    expect(alert.textContent).not.toMatch(/Close this/);
    fireEvent.click(screen.getByRole("button", { name: "Read the list again" }));
    const chip = await screen.findByRole("button", { name: "Field Sales" });
    await waitFor(() => expect(chip.className).toMatch(/bg-ember-400/));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Read the list again" })).toBeNull();
    expect(calls.filter((c) => c === "POST /api/departments").length).toBe(1);
  });

  it("no answer, then the re-read shows it was made: it is selected and the typed name clears", async () => {
    const calls = serve(noAnswer, ["fail", [{ id: "d3", name: "Field Sales" }]]);
    const input = create("Field Sales");
    await screen.findByRole("button", { name: "Read the list again" });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(calls.filter((c) => c === "POST /api/departments").length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Read the list again" }));
    const chip = await screen.findByRole("button", { name: "Field Sales" });
    await waitFor(() => expect(chip.className).toMatch(/bg-ember-400/));
    expect(input.value).toBe("");
  });

  it("no answer, then the re-read shows it was not made: Create is offered again with the name kept", async () => {
    const calls = serve(noAnswer, ["fail", []]);
    const input = create("Field Sales");
    fireEvent.click(await screen.findByRole("button", { name: "Read the list again" }));
    expect((await screen.findByRole("alert")).textContent).toBe("“Field Sales” is not in the list, so it was not created. Press Create to make it.");
    expect(input.value).toBe("Field Sales");
    const createBtn = screen.getByRole("button", { name: "Create" }) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);
    expect(calls.filter((c) => c === "POST /api/departments").length).toBe(1);
  });

  it("a cut-off create the re-read cannot find puts the cleared name back in the box", async () => {
    serve(async () => new Response('{"department":{"id":"d', { status: 200 }), ["fail", []]);
    const input = create("Field Sales");
    await screen.findByRole("button", { name: "Read the list again" });
    expect(input.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Read the list again" }));
    await waitFor(() => expect(input.value).toBe("Field Sales"));
  });

  it("a re-read that fails again keeps the button and says nothing is confirmed", async () => {
    serve(noAnswer, ["fail", "fail"]);
    create("Field Sales");
    fireEvent.click(await screen.findByRole("button", { name: "Read the list again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/still could not be read/));
    expect(screen.getByRole("button", { name: "Read the list again" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
