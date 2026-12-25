// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * 2026-12-25 sweep: transcribing an uploaded recording that got no answer said "Couldn't reach the server ... try
 * again", and trying again uploaded the file and paid for a second transcription. The recording is in storage by
 * then, so the sentence now says it is saved, that the transcript may still arrive, and that each transcription is
 * charged; and the saved-recording path is offered instead of another upload.
 */
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { SessionRecordingUpload } from "../SessionRecordingUpload";

const st = { finalize: "drop" as "drop" | "gateway" | "refuse" | "ok", retrans: 0, retransOk: false, segments: "none" as "none" | "some" | "new" | "fail" };
/** Moves Date.now() past upload-recording's run window (cross-exam round 37, D2). */
let clockOffset = 0;
const realNow = Date.now.bind(Date);
/** Lines on the call: "some" are lines it already had; "new" are the lines an upload's transcription saved. */
/** Holds the next read of the call's lines until it is released (review round 43). */
let holdNextRead: Promise<void> | null = null;
const LINES = { some: [{ id: "a1", seq: 1, text: "hi" }], new: [{ id: "b1", seq: 0, text: "hello" }, { id: "b2", seq: 1, text: "hi" }] };
function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/upload-recording/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
      if (url.endsWith("/upload-recording")) {
        if (st.finalize === "drop") throw new TypeError("Failed to fetch");
        if (st.finalize === "gateway") return new Response("<html>Gateway Timeout</html>", { status: 504 });
        if (st.finalize === "ok") return new Response(JSON.stringify({ segments: [{ speakerId: "s0", text: "hi", seq: 0 }], speakers: [{ speakerId: "s0", sample: "hi" }] }));
        return new Response(JSON.stringify({ error: "That file type isn't supported." }), { status: 400 });
      }
      if (url.endsWith("/retranscribe")) {
        st.retrans += 1;
        if (st.retransOk) return new Response(JSON.stringify({ segments: [{ speakerId: "s0", text: "hi", seq: 0 }], speakers: [{ speakerId: "s0", sample: "hi" }] }));
        throw new TypeError("Failed to fetch");
      }
      if (url.endsWith("/segments")) {
        const hold = holdNextRead;
        holdNextRead = null;
        if (hold) await hold;
        if (st.segments === "fail") return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ segments: st.segments === "none" ? [] : LINES[st.segments] }));
      }
      return new Response("{}");
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  st.finalize = "drop";
  st.retrans = 0;
  st.segments = "none";
  st.retransOk = false;
  clockOffset = 0;
  holdNextRead = null;
  vi.restoreAllMocks();
});
function passWindow() {
  clockOffset = 311_000;
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + clockOffset);
}

function upload(onTranscriptArrived?: () => Promise<unknown>) {
  const { container } = render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} onTranscriptArrived={onTranscriptArrived} />);
  fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [new File(["x"], "call.m4a", { type: "audio/mp4" })] },
  });
}

describe("transcribing an uploaded recording with no answer", () => {
  it.each(["drop", "gateway"] as const)("%s: says the recording is saved and charged per transcription, and offers the saved recording", async (kind) => {
    st.finalize = kind;
    serve();
    upload();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/recording is saved.*may still arrive.*each transcription is charged/);
    expect((screen.getByRole("button", { name: /Re-transcribe from saved recording/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/transcript may still be on its way\. Check for it before transcribing again/)).toBeTruthy();
  });

  // Supervisor round 33, broken 1: Re-transcribe was live at once and one press paid for a second transcription.
  it("re-transcribing waits for a check; no transcript frees it, one that arrived says reload, a failed read keeps it held", async () => {
    serve();
    upload();
    await screen.findByRole("alert");
    const re = screen.getByRole("button", { name: /Re-transcribe from saved recording/ }) as HTMLButtonElement;
    fireEvent.click(re);
    expect(st.retrans).toBe(0);
    st.segments = "fail";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/could not be read just now/)).toBeTruthy();
    expect(re.disabled).toBe(true);
    st.segments = "none";
    // Inside upload-recording's 300 s run, no lines yet does not mean none are coming (cross-exam round 37, D2).
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/The transcript is not there yet\. Transcribing can take up to five minutes/)).toBeTruthy();
    expect(re.disabled).toBe(true);
    passWindow();
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/No new transcript yet/)).toBeTruthy();
    expect(re.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Check for the transcript" })).toBeNull();
  });

  it("a check whose read fails is an alert, and one that fails again says so", async () => {
    serve();
    upload();
    await screen.findByRole("alert");
    st.segments = "fail";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    const line = await screen.findByText(/could not be read just now/);
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.textContent).not.toMatch(/It still did not load/);
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    await waitFor(() => expect(screen.getByText(/could not be read just now/).textContent).toMatch(/It still did not load\.$/));
    st.segments = "none";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect((await screen.findByText(/The transcript is not there yet/)).getAttribute("role")).toBe("status");
    // A new failure after a read that worked starts over.
    st.segments = "fail";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect((await screen.findByText(/could not be read just now/)).textContent).not.toMatch(/It still did not load/);
  });

  // Review round 42, SRU1/SRU3: lines that cannot be told apart still open in place, and Show opens once per press.
  it("lines there that cannot be told apart offer Show the lines, which reads the call again in place", async () => {
    st.segments = "fail";
    serve();
    const reread = vi.fn(async () => {});
    upload(reread);
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show the lines" }));
    await waitFor(() => expect(reread).toHaveBeenCalledTimes(1));
  });
  it("a double press on Show the transcript reads the call once", async () => {
    serve();
    let release = () => {};
    const reread = vi.fn(() => new Promise<void>((r) => { release = r; }));
    upload(reread);
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    const show = await screen.findByRole("button", { name: "Show the transcript" });
    fireEvent.click(show);
    fireEvent.click(show);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Opening…" })).toBeTruthy();
    release();
    // Once that read is back, Show reads the call again (review round 43).
    fireEvent.click(await screen.findByRole("button", { name: "Show the transcript" }));
    expect(reread).toHaveBeenCalledTimes(2);
  });

  // Review round 43: two presses before the screen redraws still read the call once (the ref, not only disabled).
  it("two presses on Show the transcript before a redraw read the call once", async () => {
    serve();
    const reread = vi.fn(async () => {});
    upload(reread);
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    const show = await screen.findByRole("button", { name: "Show the transcript" });
    act(() => {
      show.click();
      show.click();
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Show the transcript" })).toBeTruthy());
    expect(reread).toHaveBeenCalledTimes(1);
  });
  // Review round 43: a check still reading when a new upload answered must not decide the card afterwards.
  it("a check that comes back after a new upload answered says nothing, and Re-transcribe stays offered", async () => {
    serve();
    const reread = vi.fn(async () => {});
    const { container } = render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} onTranscriptArrived={reread} hasSavedRecording />);
    const pick = () => fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["x"], "call.m4a", { type: "audio/mp4" })] },
    });
    pick();
    await screen.findByRole("alert");
    let release = () => {};
    holdNextRead = new Promise<void>((r) => { release = r; });
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    await screen.findByRole("button", { name: "Checking…" });
    st.finalize = "ok";
    pick();
    expect(await screen.findByText("Which voice is you?")).toBeTruthy();
    st.segments = "new";
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(screen.getByRole("button", { name: /That's me/ }));
    expect(await screen.findByRole("button", { name: "Re-transcribe from saved recording" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show the transcript" })).toBeNull();
    expect(screen.queryByText(/The transcript arrived/)).toBeNull();
  });

  it("a check that comes back after a newer upload also got no answer is for the old press, and says nothing", async () => {
    serve();
    const { container } = render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} onTranscriptArrived={async () => {}} />);
    const pick = () => fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["x"], "call.m4a", { type: "audio/mp4" })] },
    });
    pick();
    await screen.findByRole("alert");
    let release = () => {};
    holdNextRead = new Promise<void>((r) => { release = r; });
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    await screen.findByRole("button", { name: "Checking…" });
    pick();
    expect(await screen.findByRole("button", { name: "Check for the transcript" })).toBeTruthy();
    st.segments = "new";
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByText(/The transcript arrived/)).toBeNull();
    expect(screen.getByRole("button", { name: "Check for the transcript" })).toBeTruthy();
  });

  // Cross-exam round 37: a later transcription that answered clears the lost one, so the card no longer speaks of it.
  it("a later successful transcription resets the lost state", async () => {
    serve();
    render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} hasSavedRecording />);
    fireEvent.click(screen.getByRole("button", { name: /Re-transcribe from saved recording/ }));
    await screen.findByRole("button", { name: "Re-transcribe again anyway" });
    st.retransOk = true;
    fireEvent.click(screen.getByRole("button", { name: "Re-transcribe again anyway" }));
    expect(await screen.findByText("Which voice is you?")).toBeTruthy();
    // Once the voice is picked the card comes back: the earlier lost press no longer decides what it says.
    fireEvent.click(screen.getByRole("button", { name: /That's me/ }));
    expect(await screen.findByRole("button", { name: "Re-transcribe from saved recording" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Re-transcribe again anyway" })).toBeNull();
    expect(screen.queryByText(/may still be running/)).toBeNull();
    expect(screen.queryByText(/re-transcribing again usually opens/)).toBeNull();
  });

  // (sweep 2026-12-25) It said "Reload the page to see it", which threw away whatever else was open or typed on the
  // screen. Show the transcript reads the call again in place, through the screen that shows it.
  it("a transcript that arrived offers Show the transcript, which reads the call again in place, and no re-transcription", async () => {
    serve();
    const reread = vi.fn(async () => {});
    upload(reread);
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText("The transcript arrived.")).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Re-transcribe from saved recording/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the transcript" }));
    await waitFor(() => expect(reread).toHaveBeenCalledTimes(1));
  });
  it("a transcript that arrived on a screen with no re-read says where it shows, never to reload", async () => {
    serve();
    upload();
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText("The transcript arrived. It shows on the call's page.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show the transcript" })).toBeNull();
  });

  it("a refusal keeps its own sentence and offers no saved-recording path", async () => {
    st.finalize = "refuse";
    serve();
    upload();
    expect((await screen.findByRole("alert")).textContent).toBe("That file type isn't supported.");
    expect(screen.queryByRole("button", { name: /Re-transcribe from saved recording/ })).toBeNull();
  });

  // Cross-exam round 35: a call that already had lines (a one-sided call in BlankReadRecovery) read "The transcript
  // arrived" after a lost upload, because the check saw the old lines; it now compares with the lines read before.
  it("a call that already had lines: the same lines are not 'arrived', and re-transcribing is freed", async () => {
    st.segments = "some";
    serve();
    upload();
    await screen.findByRole("alert");
    passWindow();
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/No new transcript yet/)).toBeTruthy();
    expect(screen.queryByText(/The transcript arrived/)).toBeNull();
    expect((screen.getByRole("button", { name: /Re-transcribe from saved recording/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("lines there and the read before the upload failed: says it cannot tell, and re-transcribing is a deliberate press", async () => {
    st.segments = "fail";
    serve();
    upload();
    await screen.findByRole("alert");
    st.segments = "new";
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/whether they came from this upload could not be told\. Look at them before transcribing again/)).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect(screen.queryByText(/The transcript arrived/)).toBeNull();
    expect((screen.getByRole("button", { name: "Re-transcribe again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Cross-exam round 35: re-transcribing writes no transcript lines, so "check for the transcript" could never find one,
  // and in BlankReadRecovery it found the call's old lines and said "The transcript arrived". A finished re-transcription
  // is kept (coaching_retranscribe_cache) and a repeat returns it with no new charge; one still running is charged again.
  it("a re-transcription with no answer: no transcript check; says when pressing again is free and when it is charged", async () => {
    st.segments = "some";
    serve();
    render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} hasSavedRecording />);
    fireEvent.click(screen.getByRole("button", { name: /Re-transcribe from saved recording/ }));
    await waitFor(() => expect(st.retrans).toBe(1));
    expect((await screen.findByRole("alert")).textContent).toBe("Re-transcribing got no answer, so it may still be running.");
    const status = screen.getByRole("status");
    expect(status.textContent).toMatch(/If it finished, re-transcribing again usually opens its result with no new charge\. If it is still running, re-transcribing now starts a second one, charged again/);
    expect(status.textContent).not.toMatch(/transcript may still|arrived/);
    expect(screen.queryByRole("button", { name: "Check for the transcript" })).toBeNull();
    const again = screen.getByRole("button", { name: "Re-transcribe again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(st.retrans).toBe(2));
  });
});
