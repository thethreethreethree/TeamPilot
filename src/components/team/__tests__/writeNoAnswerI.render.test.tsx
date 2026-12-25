// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamCsvImport } from "../TeamCsvImport";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";
import { MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

/**
 * Batch I (2026-12-24): a create whose answer is lost (a dropped connection, a gateway page) may have gone through.
 * It used to read as "Couldn't reach the server" or "Couldn't create it", which invites a second press and a duplicate.
 */
const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const gateway = () => Promise.resolve({ ok: false, status: 504, json: () => Promise.reject(new Error("html")), text: () => Promise.resolve("<html>Gateway Timeout</html>") });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("team CSV import", () => {
  it("an apply with no answer says it may have gone through and reads the team again", async () => {
    const plan = [{ line: 2, email: "a@x.co", person: "invite", role: "staff", manager: null }];
    const fetchMock = vi.fn((_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { apply?: boolean };
      return body.apply ? gateway() : json(200, { plan, errors: [], warnings: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onDone = vi.fn();
    render(<TeamCsvImport onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: /Import a team from a CSV file/ }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["email\na@x.co"], "team.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve("email\na@x.co") });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: /Import \(1 change\)/ }));
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Couldn.t reach the server/)).toBeNull();
  });

  it("a preview with no answer keeps the plain words: a preview changes nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const onDone = vi.fn();
    render(<TeamCsvImport onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: /Import a team from a CSV file/ }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["email\na@x.co"], "team.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve("email\na@x.co") });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("Couldn't reach the server.")).toBeTruthy();
    expect(screen.queryByText(MAY_HAVE_GONE_THROUGH)).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("team password create", () => {
  it("no answer says it may have been created, keeps what was typed and reads the list again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      return json(200, { passwords: [] });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText(/No team passwords yet/);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Sales Team" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Quartz-Harbor-91!lamp" } });
    const before = reads;
    fireEvent.submit(screen.getByLabelText("Title").closest("form")!);
    // 2026-12-25: the list read again shows no such password. Supervisor round 37: a second press is then a deliberate
    // "Create again anyway", never a plain Create.
    expect(await screen.findByText(/this team password is not in the list read again, so it was probably not created/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
    expect(screen.getByRole("button", { name: "Create again anyway" })).toBeTruthy();
    await waitFor(() => expect(reads).toBe(before + 1));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Sales Team");
    expect(screen.queryByText(/Couldn.t reach the server/)).toBeNull();
  });

  it("a refusal keeps the route's words and does not say it may have gone through", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) =>
      init?.method === "POST" ? json(409, { error: "A team password with that title exists." }) : json(200, { passwords: [] })));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    await screen.findByText(/No team passwords yet/);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Sales Team" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Quartz-Harbor-91!lamp" } });
    fireEvent.submit(screen.getByLabelText("Title").closest("form")!);
    expect(await screen.findByText("A team password with that title exists.")).toBeTruthy();
    expect(screen.queryByText(MAY_HAVE_GONE_THROUGH)).toBeNull();
  });
});
