import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

/**
 * Next.js configuration.
 *
 * Hardened 2026-06-02 (audit Layer 1 production-readiness flag):
 *  - Security headers on every response
 *  - standalone output for slim Docker / container deploys
 *  - Image config (no remote sources allowed yet — explicit allowlist if/when needed)
 *  - poweredByHeader disabled (no need to advertise the framework)
 *  - React strict mode (catches lifecycle bugs)
 *
 * If a remote image source is added later, add the host to images.remotePatterns
 * rather than re-enabling unrestricted optimization.
 */

// X-Frame-Options is split out because the C.A.R.E widget route MUST be
// embeddable cross-origin (it's an iframe on the customer's site) — applying
// SAMEORIGIN there would make the browser BLOCK the embed, breaking the core
// feature. Every OTHER route keeps it for clickjacking protection.
const X_FRAME_OPTIONS = {
  key: "X-Frame-Options",
  // Prevents the app from being embedded in iframes on other origins.
  // Use SAMEORIGIN (not DENY) so internal embeds can still work if needed.
  value: "SAMEORIGIN",
};

// Everything except X-Frame-Options — safe to send on the embeddable widget too.
const BASE_SECURITY_HEADERS = [
  {
    key: "X-Content-Type-Options",
    // Stops the browser from MIME-sniffing JSON as something executable.
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    // Strip the path on cross-origin navigations; keep origin so we don't break
    // analytics in the obvious way.
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    // Disable APIs the product doesn't use. Easier to allow later than to
    // remember we never blocked them.
    //
    // 2026-06-17 — microphone changed from () to (self) for Phase 9 voice:
    // Jeff's real-time call needs getUserMedia. The (self) origin restriction
    // means same-origin frames can request the mic (the dashboard widget,
    // the embedded widget served from /widget/care/...), but cross-origin
    // host pages embedding our widget via care-widget.js still need their
    // iframe element to declare allow="microphone" (handled in
    // public/care-widget.js — confirmed there).
    value: [
      "camera=()",
      "microphone=(self)",
      "geolocation=()",
      "interest-cohort=()",
      "browsing-topics=()",
    ].join(", "),
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  // NOTE on CSP: a strict CSP would block Next's inline dev scripts and
  // Anthropic/DeepSeek runtime calls. Adding one safely requires either a nonce
  // strategy or a controlled allowlist — deferred to a dedicated change.
];

// Full set (with X-Frame-Options) for normal app routes.
const SECURITY_HEADERS = [X_FRAME_OPTIONS, ...BASE_SECURITY_HEADERS];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Bake the deployed commit into the CLIENT bundle at build time so a running
  // client can tell if it's stale vs what's deployed (VersionWatcher). Vercel
  // injects VERCEL_GIT_COMMIT_SHA; empty off-Vercel (the watcher then no-ops).
  env: {
    NEXT_PUBLIC_BUILD_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },
  // Output a standalone server bundle for container deploys (Vercel ignores
  // this and uses its own runtime; Docker / Fly / Render benefit).
  output: "standalone",
  // Clip download (Gong F9.13, 2026-12-07): the download route runs the bundled ffmpeg by path (src/lib/audio/cutClip.ts),
  // so the tracer can't see it — include Vercel's linux-x64 binary in that one function only.
  outputFileTracingIncludes: {
    // "*" for the [id] segment: the key is a glob, where "[id]" would be a character class and match nothing.
    "/api/coach/remote/*/download": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
    // The silenced copy of a trimmed call (review 2026-12-13): the one other function that runs ffmpeg.
    "/api/coach/remote/*/trimmed-audio": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
    // …and the three that make a missing copy after answering (shared call, library, lesson listen).
    "/api/coach/remote/shared/*": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
    "/api/coach/remote/library": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
    "/api/coach/remote/course-assignments/listen": ["./node_modules/@ffmpeg-installer/linux-x64/ffmpeg"],
    // The Eloguard extension, zipped on request behind sign-in (it names its client, so it is never a public file).
    "/api/eloguard/download": ["./extension-eloguard/**/*"],
  },
  images: {
    // No remote sources — every image in the product is currently local.
    // Add to remotePatterns when integrating with image-hosted services.
    remotePatterns: [],
  },
  async headers() {
    return [
      {
        // Every route EXCEPT the embeddable C.A.R.E widget gets the full set
        // (incl. X-Frame-Options: SAMEORIGIN for clickjacking protection).
        source: "/((?!widget/care/|embed$|embed/).*)",
        headers: SECURITY_HEADERS,
      },
      {
        // Call embeds (RSS Phase 10b, F9.14) are DESIGNED to be framed in another site's page (a wiki, a CRM): no
        // X-Frame-Options, and frame-ancestors open. They hold no action but play and "open in EloState" (a new tab),
        // so being framed can't be used to make a viewer do anything; who may see what is decided by the API.
        source: "/embed",
        headers: [...BASE_SECURITY_HEADERS, { key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
      {
        source: "/embed/:path*",
        headers: [...BASE_SECURITY_HEADERS, { key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
      {
        // The C.A.R.E widget is DESIGNED to be iframe-embedded on customers'
        // (cross-origin) sites via care-widget.js — so it must NOT send
        // X-Frame-Options, which would make the browser block the embed. It keeps
        // every other security header; its framing/tenant security is enforced at
        // the API layer (bootstrap validates the embed token + the embedding
        // origin against allowed_origins).
        source: "/widget/care/:path*",
        headers: BASE_SECURITY_HEADERS,
      },
    ];
  },
};

/**
 * Sentry wrapper. Only kicks in when SENTRY_AUTH_TOKEN is set
 * (Vercel production / preview env). Local dev without a token
 * skips source-map upload and behaves like an un-wrapped config.
 * The runtime SDK still respects NEXT_PUBLIC_SENTRY_DSN being
 * present-or-absent — see sentry.*.config.ts.
 */
const HAS_SENTRY_AUTH = !!process.env.SENTRY_AUTH_TOKEN;

export default HAS_SENTRY_AUTH
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      // Silent CI logs unless something goes wrong.
      silent: true,
      // Source-map upload is the value-add of the wrapper. Hide
      // them from the client bundle so customers don't get them
      // in DevTools.
      //
      // widenClientFileUpload was `true` and is the documented cause of the
      // recurring 45-min Vercel build TIMEOUT (2026-07-24): it widens the
      // source-map upload to the whole client output, and that upload runs
      // ONLY when SENTRY_AUTH_TOKEN is set (Vercel prod) — never locally,
      // which is exactly why the build is 30s local / 45-min-timeout on
      // Vercel. Narrowing it to the default upload set restores a fast build
      // while keeping runtime error capture (DSN, independent of this) AND
      // symbolication of the main bundles. If a future build still times out,
      // the next lever is disabling the upload entirely (runtime Sentry stays).
      widenClientFileUpload: false,
      hideSourceMaps: true,
      disableLogger: true,
      // Tunneling routes Sentry traffic through our domain so ad
      // blockers don't drop error events. Cheap defense.
      tunnelRoute: "/monitoring",
    })
  : nextConfig;
