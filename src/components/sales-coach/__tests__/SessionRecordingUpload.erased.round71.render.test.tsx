// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { SessionRecordingUpload } from "../SessionRecordingUpload";

/**
 * Supervisor round 71: picking the rep's voice on a call erased while the picker was open said the save failed and
 * offered it again. It now closes the picker and says the call was erased.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("choosing the rep's voice on a call erased meanwhile", () => {
  it("says the call was erased and offers no retry", async () => {
    let labels = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/upload-recording/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
      if (url.endsWith("/upload-recording")) return new Response(JSON.stringify({ segments: [{ speakerId: "s0", text: "hi", seq: 0 }], speakers: [{ speakerId: "s0", sample: "hi" }] }));
      if (url.endsWith("/label-transcript")) {
        labels += 1;
        return new Response(JSON.stringify({ error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true }), { status: 410 });
      }
      return new Response("{}");
    }));
    const onLabeled = vi.fn();
    const { container } = render(<SessionRecordingUpload sessionId="s1" onLabeled={onLabeled} />);
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["x"], "call.m4a", { type: "audio/mp4" })] },
    });
    expect(await screen.findByText("Which voice is you?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /That's me/ }));
    expect((await screen.findByRole("status")).textContent).toBe("This call was erased at a customer's request, so its recording and transcript can't be saved.");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(labels).toBe(1);
    expect(onLabeled).not.toHaveBeenCalled();
  });
});
