import type { Metadata } from "next";

/* ═══════════════════════════════════════════════════════════════
   SEO helpers — one place for the site URL, the core search phrases
   and per-page metadata (title, description, canonical, social cards).
   Every route sets its OWN canonical URL, so search engines index each
   page separately instead of folding them into the home page.
   ═══════════════════════════════════════════════════════════════ */

export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.hacksprint.tech";
export const ogImage = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: "HackSprint 3.0 national-level student hackathon in Coimbatore, Tamil Nadu, February 5–6, 2027",
};

/* Focused event and location terms shared across route metadata. */
export const coreKeywords = [
  "HackSprint 3.0",
  "HackSprint 2027",
  "India's biggest student hackathon 2027",
  "national-level student hackathon India",
  "hackathon in Tamil Nadu 2027",
  "hackathon in Coimbatore 2027",
  "HackSprint 3.0 registration",
  "register for HackSprint 2027",
  "student hackathon registration India",
  "free hackathon registration",
  "36-hour hackathon",
  "KAHE hackathon",
];

type PageSeo = {
  path: string;
  title: string;
  description: string;
  keywords?: string[];
};

export function pageMetadata({ path, title, description, keywords = [] }: PageSeo): Metadata {
  const url = `${siteUrl}${path}`;
  return {
    title,
    description,
    keywords: [...keywords, ...coreKeywords],
    alternates: { canonical: path },
    openGraph: {
      title: `${title} | HackSprint 3.0`,
      description,
      url,
      type: "website",
      locale: "en_IN",
      siteName: "HACKSPRINT 3.0 — India’s Biggest Student Hackathon",
      images: [ogImage],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | HackSprint 3.0`,
      description,
      images: [ogImage.url],
    },
  };
}
