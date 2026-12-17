/**
 * Review 2026-12-17. SVG is refused: it can carry script, and this bucket is PUBLIC, so opening the logo's URL directly
 * would run it — the stored-XSS vector src/lib/storage/assets.ts already blocks for every other upload (0 tenants had a
 * logo in prod when this changed). The declared type is the browser's claim, so the first bytes must also match it.
 */
export function bytesMatchImageType(mime: string, b: Uint8Array): boolean {
  const at = (sig: number[], off = 0) => sig.every((v, i) => b[off + i] === v);
  switch (mime) {
    case "image/png":
      return at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
    case "image/jpg":
      return at([0xff, 0xd8, 0xff]);
    case "image/webp":
      return at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8); // RIFF....WEBP
    case "image/x-icon":
    case "image/vnd.microsoft.icon":
      return at([0x00, 0x00, 0x01, 0x00]);
    default:
      return false;
  }
}
