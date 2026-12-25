import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Supervisor round 32, broken 2: a refusal from inside a raised dialog was toasted under the dialog's blurred backdrop
 * (toasts z-[70], the question box z-[110]) and could not be read. Toasts must sit above every layer in the app except
 * the keep-what-you-typed note, so a new overlay raised above them fails here rather than hiding its own errors.
 */
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__" && name !== "node_modules") files(p, out);
    } else if (/\.(tsx|ts)$/.test(name)) out.push(p);
  }
  return out;
}
const layer = (cls: string) => Number(/z-\[(\d+)\]/.exec(cls)?.[1] ?? NaN);

describe("toast layer", () => {
  const toastSrc = readFileSync("src/components/ui/toast.tsx", "utf8");
  const toastZ = layer(/aria-label="Notifications"[\s\S]*?className="([^"]+)"/.exec(toastSrc)?.[1] ?? "");
  const noteSrc = readFileSync("src/components/ui/useDialog.ts", "utf8");
  const noteZ = layer(/"fixed left-1\/2 top-4[^"]*"/.exec(noteSrc)?.[0] ?? "");

  it("is above every other layer in the app and below the keep-typed note", () => {
    expect(toastZ).toBeGreaterThan(0);
    expect(noteZ).toBeGreaterThan(toastZ);
    const above: string[] = [];
    for (const f of files("src")) {
      if (f.endsWith("toast.tsx")) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/z-\[(\d+)\]/g)) {
        const z = Number(m[1]);
        if (z >= toastZ && z !== noteZ) above.push(`${f}: z-[${z}]`);
      }
    }
    expect(above).toEqual([]);
  });

  it("is above the question box that reports refusals by toast", () => {
    const prompt = readFileSync("src/components/ui/usePromptDialog.tsx", "utf8");
    expect(toastZ).toBeGreaterThan(layer(/layerClass="([^"]+)"/.exec(prompt)?.[1] ?? ""));
  });
});
