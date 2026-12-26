// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** Supervisor round 59: switching between deals and accounts keeps each ask's answer; the other is only hidden. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
function Holder({ label }: { label: string }) {
  const [answer, setAnswer] = useState("");
  return (
    <div>
      <button type="button" onClick={() => setAnswer(`${label} answer`)}>Ask {label}</button>
      {answer && <p>{answer}</p>}
    </div>
  );
}
vi.mock("../RemotePipeline", () => ({ AskPipeline: () => <Holder label="pipeline" /> }));
vi.mock("../AskAccounts", () => ({ AskAccounts: () => <Holder label="accounts" /> }));
import { RemoteAssistant } from "../RemoteAssistant";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the assistant keeps both answers (round 59)", () => {
  it("a pipeline answer is still there after a visit to accounts, and only the chosen one shows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, chats: [] }))));
    render(<RemoteAssistant />);
    fireEvent.click(screen.getByRole("button", { name: "Ask pipeline" }));
    expect(screen.getByText("pipeline answer").closest("[hidden]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    expect(screen.getByText("pipeline answer").closest("[hidden]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Ask accounts" }).closest("[hidden]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ask accounts" }));
    fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
    expect(screen.getByText("pipeline answer").closest("[hidden]")).toBeNull();
    expect(screen.getByText("accounts answer").closest("[hidden]")).not.toBeNull();
    await screen.findByText(/None yet/);
  });
});
