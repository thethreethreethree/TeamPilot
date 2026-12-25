import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import WidgetLayout from "../layout";

/**
 * The embedded Care widget's page sits inside the root layout, which already renders <html> and <body>. A second pair
 * from this layout was dropped by the browser along with its transparent background (and React could not hydrate it),
 * so the iframe on a customer's site painted an opaque square around the bubble (supervisor round 37).
 */
describe("the embedded widget layout", () => {
  it("renders no second <html> or <body>, only the marker the background rule keys on", () => {
    const html = renderToStaticMarkup(<WidgetLayout><p>chat</p></WidgetLayout>);
    expect(html).not.toMatch(/<html|<body/);
    expect(html).toMatch(/^<div data-embedded-widget-root=""[^>]*><p>chat<\/p><\/div>$/);
  });

  it("the stylesheet clears the page and body background whenever that marker is on the page", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const rule = css.match(/html:has\(\[data-embedded-widget-root\]\),\s*html:has\(\[data-embedded-widget-root\]\) body\s*\{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/background:\s*transparent/);
  });
});
