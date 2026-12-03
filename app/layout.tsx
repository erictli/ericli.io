import "./globals.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Besley } from "next/font/google";
import { PHProvider, PostHogPageview } from "./providers";
import { Suspense } from "react";
import { ThemeProvider } from "@/contexts/ThemeContext";
import NavMenu from "@/components/NavMenu";

const mondwest = localFont({
  src: "../public/fonts/PPMondwest-Regular.woff2",
  variable: "--font-mondwest",
});

const inter = localFont({
  src: "../public/fonts/InterVariable.woff2",
  variable: "--font-inter",
});

const besley = Besley({
  subsets: ["latin"],
  variable: "--font-besley-var",
});

// const abcDiatype = localFont({
//   src: "../public/fonts/ABCDiatypeVariable.woff2",
//   variable: "--font-abc-diatype",
// });

// The homepage's own words, for search results and link previews.
const DESCRIPTION =
  "Eric Li is a designer and builder based in Brooklyn. He's the co-founder of Versive and the creator of Scratch, and previously worked at Uber and Bread.";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.ericli.io"),
  title: "Eric Li",
  description: DESCRIPTION,
  alternates: {
    canonical: "https://www.ericli.io",
    types: {
      "application/rss+xml": "/feed.xml",
    },
  },
  openGraph: {
    title: "Eric Li",
    description: DESCRIPTION,
    url: "https://www.ericli.io",
    siteName: "Eric Li",
    type: "website",
    images: "/opengraph-image.png",
  },
  twitter: {
    card: "summary_large_image",
    title: "Eric Li",
    description: DESCRIPTION,
    images: "/opengraph-image.png",
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

// Paints the page background for the visitor's scheme before anything
// hydrates, so a dark-mode visitor never sees a white flash.
const schemeScript = `(function(){try{var d=window.matchMedia("(prefers-color-scheme: dark)").matches;var c=d?"#0a0a0a":"#ffffff";document.documentElement.style.backgroundColor=c;document.documentElement.dataset.scheme=d?"dark":"light";}catch(e){}})();`;

const personJsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: "Eric Li",
  url: "https://www.ericli.io",
  description: DESCRIPTION,
  jobTitle: "Co-founder",
  worksFor: {
    "@type": "Organization",
    name: "Versive",
    url: "https://getversive.com",
  },
  alumniOf: {
    "@type": "CollegeOrUniversity",
    name: "University of Chicago",
  },
  sameAs: [
    "https://linkedin.com/in/erictli",
    "https://x.com/erictli",
    "https://github.com/erictli",
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The scheme script sets attributes on <html> before hydration; React
    // should expect them rather than warn.
    <html
      lang="en"
      className={`${inter.variable} ${mondwest.variable} ${besley.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: schemeScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd) }}
        />
      </head>
      <Suspense>
        <PostHogPageview />
      </Suspense>
      <PHProvider>
        <ThemeProvider>
          <body className="transition-colors duration-800">
            <NavMenu />
            {children}
          </body>
        </ThemeProvider>
      </PHProvider>
    </html>
  );
}
