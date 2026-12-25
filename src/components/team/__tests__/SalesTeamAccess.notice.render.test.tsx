// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// The admin-only notice names the product with a space before it (cross-examination round 2/3, 2026-12-24): JSX
// dropped the line-break whitespace before `{product}` and the notice read "who usesRemote Sales".
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/team/AddAgentDialog", () => ({ AddAgentDialog: () => null }));
vi.mock("@/components/team/TeamPasswordsDialog", () => ({ TeamPasswordsDialog: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { SalesTeamAccess } from "../SalesTeamAccess";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SalesTeamAccess admin-only notice", () => {
  it.each(["Remote Sales", "Sales Coach"])("reads 'who uses %s' with the space", async (product) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ isManager: false, members: [], pendingInvites: [] }), { status: 200 })));
    render(<SalesTeamAccess product={product} />);
    const heading = await screen.findByText("Team management is admin-only");
    const text = heading.parentElement?.textContent ?? "";
    expect(text).toContain(`who uses ${product} and at what level`);
    expect(text).not.toContain(`uses${product}`);
  });
});

describe("SalesTeamAccess: a read cut off mid-answer (2026-12-24)", () => {
  it("says the team could not load, never the admin-only gate", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{\"isManager\": tr", { status: 200 })));
    render(<SalesTeamAccess product="Remote Sales" />);
    expect((await screen.findByText(/Couldn.t load your team right now/)).textContent).toContain("not an empty team");
    expect(screen.queryByText("Team management is admin-only")).toBeNull();
  });
});
