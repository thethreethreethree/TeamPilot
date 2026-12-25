// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ClassificationModal } from "../ClassificationModal";

/**
 * Cross-exam round 31 survivors: the hold on a department that may have been created must hold for Enter as well as the
 * button, must not follow the modal to the next file, and a department read back that the page already lists shows once.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Dept = { id: string; name: string };
const props = (fileId: string, departments: Dept[], open = true) => ({
  open, onClose: () => {}, fileId, initial: { title: "Plan", accessRole: "everyone" as const },
  departments, tasks: [], teamMembers: [], onSaved: () => {}, casualRemaining: 5,
});

function serve(post: () => Promise<Response>, list: Dept[] | "fail") {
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

const box = () => screen.getByPlaceholderText("+ New department (e.g. Finance)") as HTMLInputElement;

async function holdOn(name: string, departments: Dept[] = []) {
  const view = render(<ClassificationModal {...props("f1", departments)} />);
  fireEvent.change(box(), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await screen.findByRole("button", { name: "Read the list again" });
  return view;
}

describe("ClassificationModal department hold", () => {
  it("Enter in the name box does not create a held name again", async () => {
    const calls = serve(async () => { throw new TypeError("Failed to fetch"); }, "fail");
    await holdOn("Field Sales");
    fireEvent.keyDown(box(), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.filter((c) => c === "POST /api/departments")).toHaveLength(1);
  });

  it("the hold does not follow the modal to the next file", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); }, "fail");
    const view = await holdOn("Field Sales");
    view.rerender(<ClassificationModal {...props("f1", [], false)} />);
    view.rerender(<ClassificationModal {...props("f2", [])} />);
    expect(screen.queryByRole("button", { name: "Read the list again" })).toBeNull();
    fireEvent.change(box(), { target: { value: "Field Sales" } });
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a department read back that the page already lists shows once", async () => {
    serve(async () => new Response('{"department":{"id":"d', { status: 200 }), [{ id: "d9", name: "Field Sales" }]);
    render(<ClassificationModal {...props("f1", [{ id: "d9", name: "Field Sales" }])} />);
    fireEvent.change(box(), { target: { value: "Field Sales" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.getAllByRole("button", { name: "Field Sales" })).toHaveLength(1);
  });
});
