// C-DEAL-63 (Gong builder 3): "My fields" was built and tested but shown nowhere until it was mounted on the deal's
// Playbook tab. A built panel nobody can open is a data path without a render path (A21).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("RemotePipeline mounts My fields", () => {
  it("on the Playbook tab, beside the AI fields, for the open deal", () => {
    const src = readFileSync(path.join(process.cwd(), "src/components/remote-sales/RemotePipeline.tsx"), "utf8");
    expect(src).toMatch(/import \{ DealMyFields \} from "\.\/DealMyFields";/);
    expect(src).toMatch(/shown === "Playbook" && [^\n]*<DealMyFields dealId=\{p\.id\} \/>/);
  });
});
