import type { Metadata } from "next";

/**
 * Pitch page layout — sets SEO + social metadata for the public
 * pitch deck. The page itself is "use client" so it can't export
 * metadata directly; this layout wraps it.
 *
 * Per Wave AN audit (2026-06-19): the pitch page previously had
 * no metadata, meaning shared links / browser tabs showed only
 * the route path. SEO-critical for a marketing surface.
 */
export const metadata: Metadata = {
  title: { absolute: "ELOSTATE Pitch — Operating discipline for the AI era" },
  description:
    "ELOSTATE is the operating discipline for teams that refuse to perform productivity. Reasoning over activity, consequence over agreement, durability over closure.",
  openGraph: {
    title: "ELOSTATE Pitch",
    description:
      "The operating discipline for teams that refuse to perform productivity.",
    type: "website",
    // A page's openGraph replaces the layout's whole block, so the brand card is named here too.
    images: [{ url: "/og-home.png", width: 1200, height: 630, alt: "ELOSTATE" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ELOSTATE Pitch",
    description:
      "The operating discipline for teams that refuse to perform productivity.",
    images: ["/og-home.png"],
  },
};

export default function PitchLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
