// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import RosterPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const roster = (names: string[]) =>
  new Response(JSON.stringify({ employees: names.map((n, i) => ({ id: `e${i}`, name: n, role: null, skills: [], maxHoursWeek: null, status: "active" })) }), { status: 200 });

/** GETs answer the roster in turn; the POST answers with `post`. */
function stub(post: () => Promise<Response>, rosters: string[][]) {
  let reads = 0;
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return post();
    return roster(rosters[Math.min(reads++, rosters.length - 1)]!);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function add(name: string) {
  render(<RosterPage />);
  await waitFor(() => expect(screen.queryByText(/Couldn't load the roster/)).toBeNull());
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
}

// 2026-12-24 sweep: adding a person whose answer never came back said "Couldn't reach the server. Please try again."
// and did not read the roster, so trying again added the same person twice.
describe("adding a staff member", () => {
  it("no answer, and the roster read again shows the new person: the add went in and the form clears", async () => {
    const fetchMock = stub(async () => { throw new TypeError("Failed to fetch"); }, [[], ["Ana Lopez"]]);
    await add("Ana Lopez");
    expect(await screen.findByText("Ana Lopez")).toBeTruthy();
    // Read once on mount and once after the unanswered add.
    expect(fetchMock.mock.calls.filter(([, init]) => !init || !(init as RequestInit).method).length).toBe(2);
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been added|Please try again/)).toBeNull();
  });

  it("no answer and no new copy of the name: says so, keeps the form, and Add staff again anyway sends the same person once more", async () => {
    const fetchMock = stub(async () => { throw new TypeError("Failed to fetch"); }, [["Ana Lopez"], ["Ana Lopez"]]);
    await add("Ana Lopez");
    expect(await screen.findByText(/^The server did not answer, and the list below, read again, does not show a new Ana Lopez, so they were probably not added\. Press Add staff again anyway to add them\.$/)).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ana Lopez");
    const addBtn = screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement;
    expect(addBtn.textContent).toBe("Add staff again anyway");
    expect(addBtn.disabled).toBe(false);
    const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");
    expect(posts().length).toBe(1);
    fireEvent.click(addBtn);
    await waitFor(() => expect(posts().length).toBe(2));
    expect((posts()[1]![1] as RequestInit).body).toBe((posts()[0]![1] as RequestInit).body);
    // A new name is a fresh add: the button reads Add staff.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana Lopez B" } });
    expect(addBtn.textContent).toBe("Add staff");
  });

  it("a signed-out refusal says the sign-in has ended", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }), [[]]);
    await add("Ana Lopez");
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
  });

  it("a refusal shows the route's own sentence", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Only a manager can add staff." }), { status: 403 }), [[]]);
    await add("Ana Lopez");
    expect(await screen.findByText("Only a manager can add staff.")).toBeTruthy();
  });

  // Supervisor round 27: a gateway page can come after the person was added, so it is read as no answer.
  it("no answer and a re-read that fails: says the list could not be read, keeps the list on screen, and holds Add", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return roster(["Ben Ortiz"]);
    }));
    await add("Ana Lopez");
    expect(await screen.findByText(
      /^The server did not answer, so Ana Lopez may have been added, and the list could not be read again\. Press Try again to read it; Add staff waits until then, so they are not added twice\./,
    )).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect(screen.getByText("Ben Ortiz")).toBeTruthy();
    const line = screen.getByText(/Ana Lopez may have been added, and the list could not be read again/);
    expect(line.getAttribute("role")).toBe("alert");
    const addBtn = screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);
    expect(addBtn.textContent).toBe("Add staff");
    // The handler holds too: a submit that reaches it (not through the disabled button) posts nothing.
    const posted = () => (fetch as unknown as { mock: { calls: Array<[string, RequestInit | undefined]> } }).mock.calls.filter(([, i]) => i?.method === "POST").length;
    fireEvent.submit(addBtn.closest("form")!);
    await new Promise((r) => setTimeout(r, 0));
    expect(posted()).toBe(1);
  });

  // Sweep 2026-12-25: the held line said to reload the page, which threw away the form. Try again reads the roster in place.
  it("Try again on the held line: a read that finds the new person releases the hold, clears the form and says so", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return roster(reads === 1 ? ["Ben Ortiz"] : ["Ben Ortiz", "Ana Lopez"]);
    }));
    await add("Ana Lopez");
    const line = await screen.findByText(/Ana Lopez may have been added, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, but Ana Lopez was added. It is in the list below.")).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText(/may have been added/)).toBeNull();
    expect(reads).toBe(3);
    // The hold is gone, not only hidden by the cleared box: the same name typed again may be added.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana Lopez" } });
    expect((screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Try again on the held line: a read that fails again keeps the line, its Try again and the hold", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return roster(["Ben Ortiz"]);
    }));
    await add("Ana Lopez");
    const line = await screen.findByText(/Ana Lopez may have been added, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(3));
    await waitFor(() => expect(within(screen.getByText(/Ana Lopez may have been added, and the list could not be read again/)).getByRole("button", { name: "Try again" })).toBeTruthy());
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ana Lopez");
    expect((screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Try again on the held line: a read that works without the person says the list was read and keeps the hold", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return roster(["Ben Ortiz"]);
    }));
    await add("Ana Lopez");
    const line = await screen.findByText(/Ana Lopez may have been added, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the list below, read again, does not show a new Ana Lopez, so they were probably not added. Press Add staff again anyway to add them.")).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ana Lopez");
    expect((screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a gateway page with no sentence is taken as no answer: the roster is read again, not \"try again\"", async () => {
    stub(async () => new Response("<html>", { status: 502 }), [[]]);
    await add("Ana Lopez");
    expect(await screen.findByText(/does not show a new Ana Lopez, so they were probably not added/)).toBeTruthy();
    expect(screen.queryByText(/Please try again/)).toBeNull();
  });

  it("a refusal with no sentence keeps the general line", async () => {
    stub(async () => new Response("<html>", { status: 400 }), [[]]);
    await add("Ana Lopez");
    expect(await screen.findByText("Couldn't add the staff member. Please try again.")).toBeTruthy();
  });
});
