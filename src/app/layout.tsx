import { APPEARANCE_BOOT } from "@/lib/appearance-boot";
import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Inter, JetBrains_Mono, Source_Serif_4, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { SITE_URL } from "@/lib/marketing/site";
import { PwaManager } from "@/components/PwaManager";
import { MotionProvider } from "@/components/MotionProvider";
import { HoverHints } from "@/components/HoverHints";
import { ErrorNotice } from "@/components/ErrorNotice";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

// Optional reading fonts a person can pick in webmail. Not preloaded: the
// browser only downloads one when someone actually chooses it.
const atkinson = Atkinson_Hyperlegible({
  variable: "--font-atkinson",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  preload: false,
});

const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const siteUrl = SITE_URL;

const DEFAULT_TITLE = "Zinq Mail: Business Email Hosting With No Per-User Fees";
const DEFAULT_DESCRIPTION =
  "Business email on your own domain for the whole team at one flat price, not per user. Works with any mail app over IMAP and SMTP. Open source: self-host free under AGPL-3.0.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | Zinq Mail",
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: "Zinq Mail",
  authors: [{ name: "Zinq Mail", url: "https://zinqmail.com" }],
  creator: "Zinq Mail",
  publisher: "Zinq Mail",
  icons: {
    icon: [
      { url: "/favicon.svg?v=2", type: "image/svg+xml" },
      { url: "/favicon-32.png?v=2", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=2", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "Zinq Mail",
    statusBarStyle: "default",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    type: "website",
    siteName: "Zinq Mail",
    locale: "en_US",
    images: [{ url: "/og-image.png?v=3", width: 1200, height: 630, alt: "Zinq Mail" }],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/og-image.png?v=3"],
  },
};

// The public website (homepage, pricing, docs, blog, legal pages) and its
// structured data live in the mrrifat/zinq-website repository.

export const viewport: Viewport = {
  themeColor: "#11151B",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      data-motion="off"
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} ${atkinson.variable} ${sourceSerif.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head><script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT }} /></head>
      <body className="min-h-full flex flex-col font-sans bg-[#F7F8F4] text-[#11151B] dark:bg-[#0D1014] dark:text-[#EEF1EA]">
        <MotionProvider />
        <PwaManager />
        <HoverHints />
        <ErrorNotice />
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
