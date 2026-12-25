// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Creating a department from the file's classification (supervisor round 28). Settings → Departments says a lost answer
 * may have created it and reads the list again; the modal said "Network error creating department." and invited a
 * second press that made a second department. It now does what Settings does (A21: same feature, same behaviour).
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
    <ClassificationModal open onClose={() => {}} fileId="f1" initial={{ title: "Plan", accessRole: "everyone" }}
      departments={[]} tasks={[]} teamMembers={[]} onSaved={() => {}} casualRemaining={5} />,
  );

/** `post` answers the create; the list read answers `list` ("fail" for a failed read). */
function serve(post: () => Promise<Response>, list: Array<{ id: string; name: string }> | "fail") {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${u}`);
    if (u === "/api/departments" && method === "POST") return post();
    if (u === "/api/departments") return list === "fail" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ departments: list }));
    return new Response("{}");
  }));
  return calls;
}

function create(name: string) {
  modal();
  const input = screen.getByPlaceholderText("+ New department (e.g. Finance)") as HTMLInputElement;
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  return input;
}

describe("ClassificationModal: creating a department", () => {
  // Cross-exam round 31: the list read again answers the question, so it decides (it used to say "check the list" and
  // leave Create live, and a second press hit the unique index as a 500).
  it("no answer, and the list read again has it: it is selected and the box clears, with one POST", async () => {
    const calls = serve(async () => { throw new TypeError("Failed to fetch"); }, [{ id: "d1", name: "Field Sales" }]);
    const input = create("Field Sales");
    const chip = await screen.findByRole("button", { name: "Field Sales" });
    await waitFor(() => expect(chip.className).toMatch(/bg-ember-400/));
    expect(calls).toContain("GET /api/departments");
    expect(input.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(calls.filter((c) => c === "POST /api/departments").length).toBe(1);
  });

  it("no answer, and the list has it in other letters (names are unique regardless of case): it is selected", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, [{ id: "d1", name: "field sales" }]);
    create("Field Sales");
    const chip = await screen.findByRole("button", { name: "field sales" });
    await waitFor(() => expect(chip.className).toMatch(/bg-ember-400/));
  });

  it("a gateway page with no sentence, and the list read again lacks it: says it was not created and keeps the name", async () => {
    const calls = serve(async () => new Response("<html>Bad gateway</html>", { status: 502 }), []);
    const input = create("Field Sales");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, and “Field Sales” is not in the list yet. Press Create to make it.",
    );
    expect(calls).toContain("GET /api/departments");
    expect(input.value).toBe("Field Sales");
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("when the list cannot be read either, it offers a re-read in place and holds Create for that name", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, "fail");
    create("Field Sales");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, so “Field Sales” may have been created, and the list could not be read again. Read the list again before creating it again.",
    );
    expect(screen.getByRole("button", { name: "Read the list again" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("the route's sentence is shown as it is, without a re-read", async () => {
    const calls = serve(async () => new Response(JSON.stringify({ error: "Admin only." }), { status: 403 }), []);
    create("Field Sales");
    expect((await screen.findByRole("alert")).textContent).toBe("Admin only.");
    expect(calls).not.toContain("GET /api/departments");
  });

  it("a created department whose answer was cut off is found in a fresh read and selected, not created again", async () => {
    const calls = serve(async () => new Response('{"department":{"id":"d', { status: 200 }), [{ id: "d9", name: "Field Sales" }]);
    const input = create("Field Sales");
    const chip = await screen.findByRole("button", { name: "Field Sales" });
    await waitFor(() => expect(chip.className).toMatch(/bg-ember-400/));
    expect(input.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(calls.filter((c) => c === "POST /api/departments").length).toBe(1);
  });

  it("a department made normally is added and selected", async () => {
    serve(async () => new Response(JSON.stringify({ department: { id: "d2", name: "Ops" } })), []);
    const input = create("Ops");
    const chip = await screen.findByRole("button", { name: "Ops" });
    expect(chip.className).toMatch(/bg-ember-400/);
    expect(input.value).toBe("");
  });

  // Supervisor round 33, broken 3: a next name typed while the department was created was wiped when it answered.
  it("a name typed while the department was created stays in the box", async () => {
    let release: () => void = () => {};
    serve(() => new Promise<Response>((r) => { release = () => r(new Response(JSON.stringify({ department: { id: "d1", name: "Finance" } }), { status: 201 })); }), []);
    const input = create("Finance");
    fireEvent.change(input, { target: { value: "Legal" } });
    release();
    await waitFor(() => expect(screen.getByText("Finance")).toBeTruthy());
    expect(input.value).toBe("Legal");
  });
});
