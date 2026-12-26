/**
 * The screenshot a feedback report carries, safe to put in an <img>: only an inline image (data:image/png, jpeg, webp or
 * gif), which is what the capture makes. Anything else in the report's free-form payload is ignored, because a link
 * there would make the reader's browser fetch someone else's address when they open the report: a tracking pixel on
 * EloState staff, or a request sent with the reader's own sign-in (cross-exam round 50).
 */
const INLINE_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function screenshotSrc(payload: Record<string, unknown> | null | undefined): string | null {
  const v = payload?.["screenshot_data_url"];
  return typeof v === "string" && INLINE_IMAGE.test(v) ? v : null;
}
