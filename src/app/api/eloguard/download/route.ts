import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { rateLimit } from "@/lib/api/rateLimit";
import { eloguardAllowed, NO_BUILD_TEXT } from "@/lib/eloguard/access";

/**
 * The Eloguard extension, as a zip, for a signed-in company that has a build (2026-12-15).
 *
 * The package is never a public file: it is made for one client and names it, so it is zipped here from
 * extension-eloguard/ (traced into this function by next.config's outputFileTracingIncludes) after the caller is
 * checked. HEAD answers the same check without the file, so the module page can say up front whether the download
 * is for this company.
 */
export const runtime = "nodejs";

const DIR = join(process.cwd(), "extension-eloguard");

async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out.sort();
}

async function gate(req: NextRequest): Promise<NextResponse | null> {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Sign in to download Eloguard." }, { status: 401 });
  if (!eloguardAllowed(ctx.companyId)) return NextResponse.json({ error: NO_BUILD_TEXT }, { status: 403 });
  return null;
}

export async function HEAD(req: NextRequest) {
  const refused = await gate(req);
  return new NextResponse(null, { status: refused ? refused.status : 204 });
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "eloguard-download", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const refused = await gate(req);
  if (refused) return refused;

  const manifest = JSON.parse(await readFile(join(DIR, "manifest.json"), "utf8")) as { version?: string };
  const zip = new JSZip();
  const date = new Date("2026-12-15T00:00:00Z");
  for (const f of await files(DIR)) {
    zip.file(`eloguard/${relative(DIR, f).split("\\").join("/")}`, await readFile(f), { date });
  }
  const body = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new NextResponse(Buffer.from(body), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="eloguard-${manifest.version ?? "extension"}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
