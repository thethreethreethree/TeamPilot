import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The root layout renders these on every page, including the public marketing pages. A static import of the
// Supabase browser client (~230 KB) from any of them puts it in every visitor's first download, so they load
// it on demand instead.
const ROOT_LAYOUT_WIDGETS = [
  "src/components/feedback/FeedbackButton.tsx",
  "src/components/care/CareChatWidget.tsx",
];

describe("root-layout widgets", () => {
  it("are rendered by the root layout", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("FeedbackButton");
    expect(layout).toContain("CareChatWidget");
  });

  it("FeedbackButton loads its panel on demand (the panel pulls in the coach panel and the Supabase client)", () => {
    const src = readFileSync("src/components/feedback/FeedbackButton.tsx", "utf8");
    expect(src).not.toMatch(/^import[^;]*from\s+["']\.\/FeedbackPanel["']/m);
    expect(src).toMatch(/dynamic\(\s*\(\)\s*=>\s*import\(["']\.\/FeedbackPanel["']\)/);
  });

  for (const f of ROOT_LAYOUT_WIDGETS) {
    it(`${f} does not statically import the Supabase browser client`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/^import[^;]*from\s+["']@\/lib\/supabase\/client["']/m);
    });
  }

  it("instrumentation-client loads the Sentry SDK only when a DSN is set (it ran on every page with none set)", () => {
    const src = readFileSync("instrumentation-client.ts", "utf8");
    expect(src).not.toMatch(/^import[^;]*from\s+["']@sentry\/nextjs["']/m);
    expect(src).toMatch(/if \(DSN\) \{\s*void import\(["']@sentry\/nextjs["']\)/);
  });
});
