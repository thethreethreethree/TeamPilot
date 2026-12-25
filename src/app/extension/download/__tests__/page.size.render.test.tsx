// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import Page from "../page";
import manifest from "../../../../../extension/manifest.json";

afterEach(cleanup);

/**
 * Review round 41: the page said "~37 KB" while the package served was 53,103 bytes. The size is not stated (it changes
 * with every build of the zip, which is not in the repository); the version comes from the manifest.
 */
describe("/extension/download", () => {
  it("names the manifest's version and states no size that could be untrue", () => {
    render(<Page />);
    const line = screen.getByText(new RegExp(`^Version ${manifest.version.replace(/\./g, "\\.")} · \\.zip$`));
    expect(line).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bKB\b/);
  });
});
