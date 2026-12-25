// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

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

const st = { finalize: "drop" as "drop" | "gateway" | "refuse", retrans: 0, segments: "none" as "none" | "some" | "fail" };
function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/upload-recording/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
      if (url.endsWith("/upload-recording")) {
        if (st.finalize === "drop") throw new TypeError("Failed to fetch");
        if (st.finalize === "gateway") return new Response("<html>Gateway Timeout</html>", { status: 504 });
        return new Response(JSON.stringify({ error: "That file type isn't supported." }), { status: 400 });
      }
      if (url.endsWith("/retranscribe")) {
        st.retrans += 1;
        throw new TypeError("Failed to fetch");
      }
      if (url.endsWith("/segments")) {
        if (st.segments === "fail") return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ segments: st.segments === "some" ? [{ seq: 1, text: "hi" }] : [] }));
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
});

function upload() {
  const { container } = render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} />);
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
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText(/No transcript yet/)).toBeTruthy();
    expect(re.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Check for the transcript" })).toBeNull();
  });

  it("a transcript that arrived says reload and offers no re-transcription", async () => {
    st.segments = "some";
    serve();
    upload();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Check for the transcript" }));
    expect(await screen.findByText("The transcript arrived. Reload the page to see it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Re-transcribe from saved recording/ })).toBeNull();
  });

  it("a refusal keeps its own sentence and offers no saved-recording path", async () => {
    st.finalize = "refuse";
    serve();
    upload();
    expect((await screen.findByRole("alert")).textContent).toBe("That file type isn't supported.");
    expect(screen.queryByRole("button", { name: /Re-transcribe from saved recording/ })).toBeNull();
  });

  it("a re-transcription with no answer says the same", async () => {
    serve();
    render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} hasSavedRecording />);
    fireEvent.click(screen.getByRole("button", { name: /Re-transcribe from saved recording/ }));
    await waitFor(() => expect(st.retrans).toBe(1));
    expect((await screen.findByRole("alert")).textContent).toMatch(/may still arrive.*each transcription is charged/);
  });
});
