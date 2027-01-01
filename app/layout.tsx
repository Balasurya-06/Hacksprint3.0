import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import SiteOnly from "@/components/SiteOnly";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import ChatBot from "@/components/ChatBot";
import PauseOffscreenAnimations from "@/components/PauseOffscreenAnimations";
import { Analytics } from "@vercel/analytics/next";

import { faqs } from "@/data/faq";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.hacksprint.tech";
const siteTitle = "HackSprint 3.0 2027 | India’s Biggest Hackathon in Coimbatore";
const siteDescription =
  "Register free for HackSprint 3.0, India’s biggest national-level student hackathon in Coimbatore, Tamil Nadu. 36 hours at KAHE, Feb 5–6, 2027; apply by Dec 28, 2026.";
const registerUrl = "https://hacksprint-3.devfolio.co/overview";

/* Developer & organizer credit — lives only in SEO metadata / structured data, not in the visible UI. */
const developer = {
  name: "Balasurya Suresh Kumar",
  alternateName: "Balasurya",
  url: "https://balasurya02.vercel.app",
};

const inter = localFont({ src: "./fonts/inter.woff2", variable: "--font-inter", weight: "400 900" });

/* Premium display face for the hero wordmark — Archivo with its width
   axis, used expanded (wdth 125) at Black weight.
   The fonts in ./fonts are the Google originals cut down to the weights,
   widths and letters this site uses (Archivo: 88 KB → 21 KB). */
const archivo = localFont({ src: "./fonts/archivo.woff2", variable: "--font-archivo", weight: "700 900", declarations: [{ prop: "font-stretch", value: "112% 125%" }] });

/* Self-hosted via next/font (served from our own domain, preloaded, with
   size-matched fallbacks) instead of a render-blocking Google Fonts
   @import chain in globals.css — that chain was a big part of the slow
   first load on phones. Canvas code reads the family names from these CSS variables. */
const anton = localFont({ src: "./fonts/anton.woff2", variable: "--font-anton", weight: "400" });
const jetbrains = localFont({ src: "./fonts/jetbrains.woff2", variable: "--font-jetbrains", weight: "400 800" });
/* Below-the-fold faces (timeline script, hacker-pass canvas): no preload. */
const marker = localFont({ src: "./fonts/marker.woff2", variable: "--font-marker", weight: "400", preload: false });
const rammetto = localFont({ src: "./fonts/rammetto.woff2", variable: "--font-rammetto", weight: "400", preload: false });


export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteTitle,
    template: "%s | HackSprint 3.0",
  },
  description: siteDescription,
  applicationName: "HACKSPRINT 3.0",
  keywords: [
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
    "college hackathon 2027",
    "offline student hackathon India",
    "36-hour hackathon",
    "KAHE hackathon Coimbatore",
    "Devfolio hackathon",
    "AgroTech hackathon",
    "EduTech hackathon",
    "MedTech hackathon",
    "WildVision Tech hackathon",
    "Open Innovation hackathon",
    "Karpagam Academy of Higher Education",
    "Metaverse Students Association",
  ],
  authors: [
    { name: developer.name, url: developer.url },
    { name: "HACKSPRINT 3.0 Organizing Team", url: siteUrl },
  ],
  creator: developer.name,
  publisher: "Karpagam Academy of Higher Education",
  category: "Technology",
  classification: "National-Level Student Hackathon",
  formatDetection: { telephone: false, email: false, address: false },
  robots: {
    index: true,
    follow: true,
    "max-image-preview": "large",
    "max-snippet": -1,
    "max-video-preview": -1,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  alternates: {
    canonical: "/",
  },
  /* Set NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION to the Search Console token to verify the domain. */
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: siteUrl,
    type: "website",
    locale: "en_IN",
    siteName: "HackSprint 3.0 — National Student Hackathon in Coimbatore",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "HackSprint 3.0 national-level student hackathon at KAHE, Coimbatore, Tamil Nadu, February 5–6, 2027",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og.png"],
    creator: developer.name,
  },
  other: {
    designer: developer.name,
    "geo.region": "IN-TN",
    "geo.placename": "Coimbatore, Tamil Nadu, India",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const developerRef = { "@id": `${siteUrl}/#developer` };
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: "HACKSPRINT 3.0",
        alternateName: ["HackSprint 3.0", "HackSprint 2027"],
        url: siteUrl,
        description: siteDescription,
        publisher: { "@id": `${siteUrl}/#organization` },
        creator: developerRef,
        author: developerRef,
        inLanguage: "en-IN",
      },
      {
        "@type": "WebPage",
        "@id": `${siteUrl}/#webpage`,
        url: siteUrl,
        name: siteTitle,
        description: siteDescription,
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#hacksprint-3` },
        primaryImageOfPage: { "@type": "ImageObject", url: `${siteUrl}/og.png`, width: 1200, height: 630 },
        inLanguage: "en-IN",
      },
      {
        "@type": "Person",
        "@id": `${siteUrl}/#developer`,
        name: developer.name,
        alternateName: developer.alternateName,
        url: developer.url,
        sameAs: [developer.url],
        jobTitle: "Developer & Organizer, HACKSPRINT 3.0",
        worksFor: { "@id": `${siteUrl}/#organization` },
      },
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "HACKSPRINT 3.0",
        url: siteUrl,
        logo: `${siteUrl}/3.0.png`,
        email: "mailto:hacksprint.official@gmail.com",
        contactPoint: [
          {
            "@type": "ContactPoint",
            telephone: "+91-95970-75831",
            email: "hacksprint.official@gmail.com",
            contactType: "customer support",
            areaServed: "IN",
            availableLanguage: ["English", "Tamil"],
          },
        ],
        founder: developerRef,
        sameAs: [
          "https://www.instagram.com/hacksprint3.0",
          "https://www.linkedin.com/showcase/hacksprint3-0/",
          registerUrl,
        ],
        parentOrganization: {
          "@type": "CollegeOrUniversity",
          name: "Karpagam Academy of Higher Education",
        },
      },
      {
        "@type": "Event",
        "@id": `${siteUrl}/#hacksprint-3`,
        name: "HackSprint 3.0 — India’s Biggest National-Level Student Hackathon",
        alternateName: ["HackSprint 3.0", "HackSprint 2027", "HackSprint 3.0 National Level Hackathon"],
        description:
          "A free 36-hour national-level student hackathon in Coimbatore, Tamil Nadu. Register for HackSprint 3.0 to build across five tracks at Karpagam Academy of Higher Education on February 5–6, 2027.",
        url: siteUrl,
        image: [`${siteUrl}/og.png`, `${siteUrl}/3.0.png`],
        eventStatus: "https://schema.org/EventScheduled",
        duration: "PT36H",
        typicalAgeRange: "17-25",
        about: ["AgroTech", "EduTech", "MedTech", "WildVision Tech", "Open Innovation", "Artificial Intelligence", "Software development"].map((name) => ({ "@type": "Thing", name })),
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        startDate: "2027-02-05T09:00:00+05:30",
        endDate: "2027-02-06T20:00:00+05:30",
        inLanguage: "en-IN",
        isAccessibleForFree: true,
        audience: { "@type": "EducationalAudience", educationalRole: "student", audienceType: "College students across India" },
        keywords:
          "HackSprint 3.0, India's biggest national-level student hackathon, Coimbatore hackathon 2027, Tamil Nadu hackathon, free student hackathon registration, 36-hour hackathon",
        location: {
          "@type": "Place",
          name: "Karpagam Academy of Higher Education",
          address: {
            "@type": "PostalAddress",
            streetAddress: "Salem–Kochi Highway, Eachanari",
            addressLocality: "Coimbatore",
            addressRegion: "Tamil Nadu",
            postalCode: "641021",
            addressCountry: "IN",
          },
        },
        organizer: [{ "@id": `${siteUrl}/#organization` }, developerRef],
        sponsor: [
          { "@type": "Organization", name: "Devfolio", url: "https://devfolio.co" },
          { "@type": "Organization", name: "Adaption", url: "https://adaptionlabs.ai" },
          { "@type": "Organization", name: "Eventopia", url: "https://eventopia.in" },
        ],
        offers: {
          "@type": "Offer",
          name: "Free registration",
          url: registerUrl,
          availability: "https://schema.org/InStock",
          price: "0",
          priceCurrency: "INR",
          validFrom: "2026-11-08T09:00:00+05:30",
          validThrough: "2026-12-28T23:59:59+05:30",
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <html lang="en-IN" className={`${inter.variable} ${archivo.variable} ${anton.variable} ${jetbrains.variable} ${marker.variable} ${rammetto.variable}`}>
      <body>
        {/* Fixed site-wide backdrop: the content scrolls over it on every page. */}
        <SiteOnly><div className="site-bg" aria-hidden="true" /><Navbar /></SiteOnly>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <main className="site-main">{children}</main>
        <SiteOnly>
        <section className="venue-map" aria-labelledby="venue-map-title">
          <div className="venue-map-marquee" aria-hidden="true">
            <div className="venue-map-marquee-track">
              {[0, 1].map((copy) => (
                <span key={copy}>
                  REGISTER NOW <b>|</b> LIMITED SEATS <b>|</b> JOIN THE REVOLUTION <b>|</b> HACKSPRINT 3.0 <b>|</b>
                </span>
              ))}
            </div>
          </div>
          <div className="venue-map-frame">
            <div className="venue-map-card">
              <p className="venue-map-eyebrow">HackSprint 3.0 venue</p>
              <h2 id="venue-map-title">Karpagam Academy of Higher Education</h2>
              <p>Salem–Kochi Highway, Eachanari, Coimbatore, Tamil Nadu 641021</p>
              <a
                href="https://www.google.com/maps/search/?api=1&query=Karpagam+Academy+of+Higher+Education%2C+Coimbatore"
                target="_blank"
                rel="noreferrer"
              >
                Open in Maps ↗
              </a>
            </div>
            <iframe
              title="Karpagam Academy of Higher Education location map"
              src="https://www.google.com/maps?q=Karpagam+Academy+of+Higher+Education%2C+Coimbatore&output=embed"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </section>
        <Footer />
        <ChatBot />
        <PauseOffscreenAnimations />
        </SiteOnly>
        <Analytics />
      </body>
    </html>
  );
}
