// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * The Read Phase across a conversation switch (review 2026-12-15). The inbox keeps one panel mounted and swaps the
 * conversation id. An already-read conversation auto-collapses the panel, and that collapse carried over to the next,
 * unread conversation; a slow answer for the previous conversation could also land on the new one.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: ReactNode }) => <>{children}</> }));

import { ReadPhasePanel } from "../ReadPhasePanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const read = (over: Record<string, unknown>) => ({
  customerHasHistory: false,
  priorConversations: [],
  similarResolutions: [],
  keywords: ["router"],
  readingCompleteAt: null,
  ...over,
});
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe("Read Phase — switching conversations", () => {
  it("an unread conversation opens expanded after an already-read one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("/convA/") ? ok(read({ readingCompleteAt: "2026-12-14T10:00:00Z" })) : ok(read({ keywords: ["billing"] })),
      ),
    );
    const { rerender } = render(<ReadPhasePanel conversationId="convA" />);
    expect(await screen.findByText("Reviewed")).toBeTruthy();
    expect(screen.queryByText(/This is fresh ground/)).toBeNull(); // A is collapsed

    rerender(<ReadPhasePanel conversationId="convB" />);
    expect(await screen.findByText(/billing/)).toBeTruthy(); // B is expanded
    expect(screen.queryByText("Reviewed")).toBeNull();
  });

  it("a late answer for the previous conversation is not shown on the new one", async () => {
    let releaseA: (v: unknown) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.includes("/convA/")
          ? new Promise((r) => {
              releaseA = r;
            })
          : Promise.resolve(ok(read({ keywords: ["billing"] }))),
      ),
    );
    const { rerender } = render(<ReadPhasePanel conversationId="convA" />);
    rerender(<ReadPhasePanel conversationId="convB" />);
    expect(await screen.findByText(/billing/)).toBeTruthy();
    await act(async () => {
      releaseA(ok(read({ keywords: ["router"] })));
    });
    expect(screen.queryByText(/router/)).toBeNull();
    expect(screen.getByText(/billing/)).toBeTruthy();
  });
});
