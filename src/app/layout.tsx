import type { Metadata, Viewport } from "next";
import {
  Anton,
  Bangers,
  Bebas_Neue,
  Bricolage_Grotesque,
  Geist,
  Geist_Mono,
  Montserrat,
  Noto_Sans_Devanagari,
  Noto_Sans_Kannada,
  Noto_Sans_Tamil,
  Noto_Sans_Telugu,
  Oswald,
  Permanent_Marker,
  Playfair_Display,
  Plus_Jakarta_Sans,
  Poppins,
  Rubik,
  Space_Grotesk,
  Syne,
  Titan_One,
} from "next/font/google";
import Script from "next/script";
import "./globals.css";
import AdSenseScript from "@/components/AdSenseScript";
import RouteScrollReset from "@/components/RouteScrollReset";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import AppDialogHost from "@/components/CustomDialog";
import { JsonLd } from "@/components/JsonLd";
import { SITE, OG_IMAGE } from "@/lib/site";
import { siteJsonLd } from "@/lib/seo";
import { EMBED_BOOT_SCRIPT } from "@/lib/embed";
import { ADSENSE_CLIENT } from "@/lib/adsense";
import { ADMAVEN_SCRIPT } from "@/lib/admaven";

// Body: Geist (clean, neutral UI text). Headings: Bricolage Grotesque (characterful display).
// Timecodes & numbers: Geist Mono.
const body = Geist({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const heading = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
});

const code = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-code",
  display: "swap",
});

// Viral caption & Indic fonts (self-hosted at build time so canvas rendering never taints)
const capMontserrat = Montserrat({ subsets: ["latin"], weight: ["700", "800", "900"], variable: "--font-cap-montserrat", display: "swap" });
const capAnton = Anton({ subsets: ["latin"], weight: ["400"], variable: "--font-cap-anton", display: "swap" });
const capBebas = Bebas_Neue({ subsets: ["latin"], weight: ["400"], variable: "--font-cap-bebas", display: "swap" });
const capOswald = Oswald({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-cap-oswald", display: "swap" });
const capBangers = Bangers({ subsets: ["latin"], weight: ["400"], variable: "--font-cap-bangers", display: "swap" });
const capPoppins = Poppins({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-cap-poppins", display: "swap" });
const capRubik = Rubik({ subsets: ["latin"], weight: ["700", "800", "900"], variable: "--font-cap-rubik", display: "swap" });
const capSyne = Syne({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-cap-syne", display: "swap" });
const capJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-cap-jakarta", display: "swap" });
const capTitan = Titan_One({ subsets: ["latin"], weight: ["400"], variable: "--font-cap-titan", display: "swap" });
const capSpace = Space_Grotesk({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-cap-space", display: "swap" });
const capMarker = Permanent_Marker({ subsets: ["latin"], weight: ["400"], variable: "--font-cap-marker", display: "swap" });
const capPlayfair = Playfair_Display({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-cap-playfair", display: "swap" });
// Every weight a caption font uses (Bebas/Anton 400 … Montserrat/Rubik 900), so Tamil letters match the style.
const capTamil = Noto_Sans_Tamil({ subsets: ["tamil"], weight: ["400", "600", "700", "800", "900"], variable: "--font-cap-tamil", display: "swap" });
const capDevanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["600", "700", "800"], variable: "--font-cap-devanagari", display: "swap" });
const capTelugu = Noto_Sans_Telugu({ subsets: ["telugu"], weight: ["600", "700", "800"], variable: "--font-cap-telugu", display: "swap" });
const capKannada = Noto_Sans_Kannada({ subsets: ["kannada"], weight: ["600", "700", "800"], variable: "--font-cap-kannada", display: "swap" });

const FONT_VARS = [
  body.variable,
  heading.variable,
  code.variable,
  capMontserrat.variable,
  capAnton.variable,
  capBebas.variable,
  capOswald.variable,
  capBangers.variable,
  capPoppins.variable,
  capRubik.variable,
  capSyne.variable,
  capJakarta.variable,
  capTitan.variable,
  capSpace.variable,
  capMarker.variable,
  capPlayfair.variable,
  capTamil.variable,
  capDevanagari.variable,
  capTelugu.variable,
  capKannada.variable,
].join(" ");

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    // <=60 chars: fits Google's title width and leads with target head queries
    default: "Free Video Cutter Online – Cut & Split Video | CodeLove",
    template: `%s | VideoCut`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  authors: [{ name: SITE.creator, url: SITE.creatorUrl }],
  creator: SITE.creator,
  publisher: SITE.brand,
  category: "multimedia",
  formatDetection: { telephone: false, email: false, address: false },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  keywords: [
    "video cut",
    "videocut",
    "video shorts cutter",
    "free video shorts cutter",
    "video cutter online",
    "free video cutter",
    "youtube shorts cutter",
    "split video into parts",
    "split video into 2 parts",
    "cut video into equal parts",
    "cut video into 30 second clips",
    "video splitter online free",
    "convert video to 9:16",
    "landscape to shorts converter",
    "blur background shorts",
    "youtube shorts maker",
    "reels splitter",
    "cut long video into shorts",
    "extract tamil audio from mkv",
    "multi audio video cutter",
    "free video splitter no watermark",
    "codelove",
    "codelove video cut",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: SITE.name,
    title: "Video Cut — Free Video Shorts Cutter & Online Splitter",
    description: SITE.description,
    images: [
      {
        url: OG_IMAGE.url,
        width: OG_IMAGE.width,
        height: OG_IMAGE.height,
        alt: OG_IMAGE.alt,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Video Cut — Free Video Shorts Cutter & Online Splitter",
    description: SITE.description,
    images: [{ url: OG_IMAGE.url, alt: OG_IMAGE.alt }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={FONT_VARS}
    >
      <head>
        <link rel="sitemap" type="application/xml" href="https://videocut.codelove.in/sitemap.xml" />
        {ADSENSE_CLIENT ? <meta name="google-adsense-account" content={ADSENSE_CLIENT} /> : null}
        {/* Embedded in UTubeFlow? Mark <html data-embed> before paint so the site chrome is hidden without a flash. */}
        <script dangerouslySetInnerHTML={{ __html: EMBED_BOOT_SCRIPT }} />
        {/* AdMaven Pop + Floater: switch on or off in src/lib/admaven.ts */}
        {ADMAVEN_SCRIPT ? <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: ADMAVEN_SCRIPT }} /> : null}
      </head>
      <body className="min-h-screen flex flex-col font-sans bg-[color:var(--bg)] text-[color:var(--fg)]">
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-J7DRBBQ79D" strategy="afterInteractive" />
        <Script id="ga4-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', 'G-J7DRBBQ79D');`}
        </Script>
        <Script src="https://admin.codelove.in/t.js" strategy="afterInteractive" />
        {ADSENSE_CLIENT ? <AdSenseScript client={ADSENSE_CLIENT} /> : null}
        <JsonLd data={siteJsonLd()} />
        <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false}>
          <RouteScrollReset />
          <a
            href="#main"
            className="site-chrome sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[color:var(--fg)] focus:px-4 focus:py-2 focus:text-[color:var(--bg)]"
          >
            Skip to content
          </a>
          <Header />
          <main id="main" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
            {children}
          </main>
          <Footer />
          <AppDialogHost />
        </ThemeProvider>
      </body>
    </html>
  );
}
