// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/**
 * 2026-12-25 sweep: a prep document whose save got no answer said "Couldn't add that file ... try again", and trying
 * again uploaded it and added a second copy (reading a file can outlast the answer). It is now decided from the
 * prep's list read again, with Check again in place of a blind retry; an image's Add waits for that check.
 */
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));

import { MeetingPrepUp } from "../MeetingPrepUp";

type Doc = { id: string; filename: string; kind: string; note: string; extractedText: string };
const st = { confirms: 0, confirm: "drop" as "drop" | "refuse" | "cut", docs: [] as Doc[], readFails: false, okNames: [] as string[] };
const doc = (id: string, filename: string, kind = "pdf"): Doc => ({ id, filename, kind, note: "", extractedText: "" });

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : null;
      if (url === "/api/coach/meeting-prep" && method === "POST") return new Response(JSON.stringify({ prep: { id: "prep-1" } }));
      if (url.endsWith("/document") && body?.kind === "sign") return new Response(JSON.stringify({ storagePath: "co1/x", token: "t" }));
      if (url.endsWith("/document") && body?.kind === "confirm") {
        st.confirms += 1;
        if (st.okNames.includes(body.filename)) {
          const made = doc(`ok-${st.confirms}`, body.filename);
          st.docs = [...st.docs, made];
          return new Response(JSON.stringify({ document: made }));
        }
        if (st.confirm === "refuse") return new Response(JSON.stringify({ error: "Uploaded file not found." }), { status: 400 });
        if (st.confirm === "cut") return new Response("", { status: 200 });
        throw new TypeError("Failed to fetch");
      }
      if (url === "/api/coach/meeting-prep/prep-1" && method === "GET") {
        if (st.readFails) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ prep: { id: "prep-1" }, documents: st.docs }));
      }
      return new Response(JSON.stringify({}));
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  st.confirms = 0;
  st.confirm = "drop";
  st.docs = [];
  st.readFails = false;
  st.okNames = [];
  vi.restoreAllMocks();
});

async function pick(file: File) {
  render(<MeetingPrepUp />);
  await waitFor(() => expect(screen.getByText("Documents")).toBeTruthy());
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
}
const pdf = () => new File(["agenda"], "agenda.pdf", { type: "application/pdf" });

describe("a prep document save with no answer", () => {
  it("the list read again has it: it is listed, with no error", async () => {
    serve();
    st.docs = [doc("d1", "agenda.pdf")];
    await pick(pdf());
    expect(await screen.findByText("agenda.pdf")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("not in the list yet: says it may still be added and offers Check again, which then finds it", async () => {
    serve();
    await pick(pdf());
    expect((await screen.findByRole("alert")).textContent).toMatch(/may still be added.*not in the list yet/);
    st.docs = [doc("d1", "agenda.pdf")];
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("agenda.pdf")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(st.confirms).toBe(1);
  });

  it("the list cannot be read: says it may have been added", async () => {
    serve();
    st.readFails = true;
    await pick(pdf());
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been added, and the list could not be read again/);
  });

  it("an image with no answer keeps its note step but holds Add image for that file", async () => {
    serve();
    await pick(new File(["x"], "board.png", { type: "image/png" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add image" }));
    await screen.findByRole("alert");
    expect((screen.getByRole("button", { name: "Add image" }) as HTMLButtonElement).disabled).toBe(true);
    expect(st.confirms).toBe(1);
  });

  it("a refusal shows the route's sentence and offers no check", async () => {
    serve();
    st.confirm = "refuse";
    await pick(pdf());
    expect((await screen.findByRole("alert")).textContent).toBe("Uploaded file not found.");
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  // Supervisor round 33, broken 2 (cross-exam D4).
  it("the same PDF picked again while its save may have gone in is not sent again", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [pdf()] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may already be added\. Press Check again/);
    expect(st.confirms).toBe(1);
  });

  // Cross-exam round 34, D3: Check again finding one image wiped a different image picked meanwhile, and its note.
  it("Check again that finds one image keeps a different image picked meanwhile, with its note", async () => {
    serve();
    await pick(new File(["x"], "a.png", { type: "image/png" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add image" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["y"], "b.png", { type: "image/png" })] } });
    const note = (await screen.findByLabelText(/Add a note describing what this image shows/)) as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: "Whiteboard from Tuesday" } });
    st.docs = [doc("d1", "a.png", "image")];
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Check again" })).toBeNull());
    expect((screen.getByLabelText(/Add a note describing what this image shows/) as HTMLTextAreaElement).value).toBe("Whiteboard from Tuesday");
    expect(screen.getByText("b.png")).toBeTruthy();
  });

  it("Check again that reads the list without the file says it was not added and frees it to add again", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    // Past the save's time on the server (cross-exam round 35, D3).
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 131_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/is not in the list, so it was not added\. You can add it again/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [pdf()] } });
    await waitFor(() => expect(st.confirms).toBe(2));
  });

  // Cross-exam round 34 survivor (MPU cutOffSettles): a 200 cut off in transit carries no document, so it is settled
  // from the list read again, never added to the screen as an empty row.
  it("a 200 cut off in transit: the list read again shows it, with one save", async () => {
    serve();
    st.confirm = "cut";
    st.docs = [doc("d1", "agenda.pdf")];
    await pick(pdf());
    expect(await screen.findByText("agenda.pdf")).toBeTruthy();
    expect(screen.getAllByText("agenda.pdf")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(st.confirms).toBe(1);
  });

  // Cross-exam round 35, D3: the confirm route reads the file for up to two minutes before the row exists, so a Check
  // again inside that time that finds nothing keeps the hold.
  it("Check again soon after, with nothing in the list yet: still held, and says it may still be read", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/is not in the list yet: reading a file can take up to two minutes/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [pdf()] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may already be added/);
    expect(st.confirms).toBe(1);
  });

  // Cross-exam round 35, D4: adding another document dropped this one's hold, and picking it again saved it twice.
  it("adding a different document keeps the first one held", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    st.okNames = ["notes.pdf"];
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("notes.pdf")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [pdf()] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may already be added/);
    expect(st.confirms).toBe(2);
  });

  // Cross-exam round 39, minor: a second file with no answer that the re-read showed landed wiped the first file's sentence.
  it("a second file with no answer that landed keeps the first held file's sentence", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    st.docs = [doc("n1", "notes.pdf")];
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(st.confirms).toBe(2));
    expect(await screen.findByText("notes.pdf")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("“agenda.pdf” may have been added. Press Check again before adding it again."));
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("a second file added with an answer keeps the first held file's sentence (cross-exam round 39, minor)", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    st.okNames = ["notes.pdf"];
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("notes.pdf")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("“agenda.pdf” may have been added. Press Check again before adding it again.");
  });

  // Cross-exam round 37: nothing failed when a second document with no answer dropped the first one's hold.
  it("two documents both with no answer: the first stays held after the second", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(st.confirms).toBe(2));
    await screen.findByText(/“notes\.pdf” may still be added/);
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [pdf()] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/“agenda\.pdf” may already be added/);
    expect(st.confirms).toBe(2);
  });

  // Cross-exam round 37, D11: Check again over two held files kept only the last file's sentence, so the first file's
  // "you can add it again" was lost when the second was found.
  it("Check again over two held files says what happened to each", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    await screen.findByText(/“notes\.pdf” may still be added/);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 131_000);
    st.docs = [doc("d2", "notes.pdf")];
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/“agenda\.pdf” is not in the list, so it was not added\. You can add it again/)).toBeTruthy();
    expect(screen.getByText("notes.pdf")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
  });

  it("Check again over two held files that are both missing names each one", async () => {
    serve();
    await pick(pdf());
    await screen.findByRole("alert");
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(["n"], "notes.pdf", { type: "application/pdf" })] } });
    await screen.findByText(/“notes\.pdf” may still be added/);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 131_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const line = await screen.findByText(/“agenda\.pdf” is not in the list, so it was not added/);
    expect(line.textContent).toMatch(/“notes\.pdf” is not in the list, so it was not added/);
  });
});
