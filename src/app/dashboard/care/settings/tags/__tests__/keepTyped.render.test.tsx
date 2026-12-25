// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/** C.A.R.E tags (sweep 2026-12-25): a name typed while a tag is created is kept; the name sent clears. */
vi.mock("@/components/care/SettingsTabs", () => ({ SettingsTabs: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
import CareTagsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount() {
  const st = { release: () => {}, tags: [] as Array<{ id: string; name: string; color: string }> };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as { name: string; color: string };
      await new Promise<void>((r) => { st.release = r; });
      st.tags.push({ id: `t${st.tags.length}`, name: b.name, color: b.color });
      return new Response(JSON.stringify({ tag: st.tags.at(-1) }));
    }
    return new Response(JSON.stringify({ tags: st.tags }));
  }));
  render(<CareTagsPage />);
  return st;
}
const box = () => screen.getByLabelText("Name") as HTMLInputElement;

describe("C.A.R.E tags keep a name typed while one is created", () => {
  it("a name changed while the tag saved stays", async () => {
    const st = mount();
    fireEvent.change(box(), { target: { value: "billing" } });
    fireEvent.click(screen.getByRole("button", { name: /Create/ }));
    fireEvent.change(box(), { target: { value: "bug" } });
    await act(async () => { st.release(); });
    await screen.findByText("billing");
    expect(box().value).toBe("bug");
  });

  it("the name sent clears when the box still holds it", async () => {
    const st = mount();
    fireEvent.change(box(), { target: { value: "billing" } });
    fireEvent.click(screen.getByRole("button", { name: /Create/ }));
    await act(async () => { st.release(); });
    await screen.findByText("billing");
    expect(box().value).toBe("");
  });
});
