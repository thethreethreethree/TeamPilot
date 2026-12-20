// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/** C-CS-06: Feature requests from calls with Possible requests not flagged yet opened, one being filed. Synthetic lines. */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { FeatureRequests } from "@/components/remote-sales/FeatureRequests";

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const s = (sessionId: string, seq: number, t: number, text: string, category: string, label: string) => ({ sessionId, seq, t, text, category, label, startedAt: "2026-12-15T10:00:00Z" });

describe("capture", () => {
  it("suggested feature requests", async () => {
    stubBrowserApis();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("/suggested")) return ok({ available: true, calls: 48, more: false, suggestions: [
        s("c1", 7, 95, "Does it integrate with Salesforce? That's where our whole team lives.", "capability", "Acme Dental"),
        s("c2", 3, 210, "I wish it could pull in our Outlook calendar automatically.", "wish", "Birch Realty"),
        s("c3", 11, 402, "Are there plans to add Spanish? Half our customers prefer it.", "roadmap", "Cedar Clinic"),
      ] });
      return ok({ available: true, days: 90, erased: 0, groups: [{ title: "Spanish menu", calls: 3, count: 4, moments: [] }] });
    }));
    const { container } = render(<div className="p-4"><FeatureRequests /></div>);
    fireEvent.click(await screen.findByRole("button", { name: "Possible requests not flagged yet" }));
    await screen.findByRole("list", { name: "Possible feature requests" });
    fireEvent.click(screen.getAllByRole("button", { name: "File as a request" })[0]!);
    capture("suggested-requests", container, { width: 1000, height: 640 });
  });
});
