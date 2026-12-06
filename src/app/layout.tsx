import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { PwaManager } from "@/components/PwaManager";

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

const siteUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.NODE_ENV === "production"
    ? "https://zinqmail.com"
    : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Zinq Mail — Business Email Without the Per-Seat Tax",
    template: "%s | Zinq Mail",
  },
  description:
    "Business email on your own domain for one flat price per team, not per seat. Self-host free under AGPL-3.0 with built-in SMTP, DKIM signing, and DNS verification.",
  keywords: [
    "self-hosted email server",
    "open source webmail",
    "custom domain email hosting",
    "docker smtp server",
    "dkim spf dmarc webmail",
    "zinq mail",
    "zinq",
  ],
  authors: [
    { name: "Md Rokonuzzaman Rifat", url: "https://github.com/mrrifat" },
  ],
  creator: "Md Rokonuzzaman Rifat",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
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
    title: "Zinq Mail — Business Email Without the Per-Seat Tax",
    description:
      "Flat-price business email on your own domain. Built-in SMTP, DKIM signing, live DNS checks, and SQLite storage.",
    type: "website",
    siteName: "Zinq Mail",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Zinq Mail — Business Email Without the Per-Seat Tax",
    description:
      "Flat-price business email on your own domain. Built-in SMTP, DKIM signing, live DNS checks, and SQLite storage.",
    images: ["/og-image.png"],
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Zinq Mail",
  applicationCategory: "CommunicationApplication",
  operatingSystem: "Linux, macOS, Docker",
  description:
    "Open-source self-hosted email hosting platform and webmail client with built-in SMTP, DKIM signing, and custom domain DNS verification.",
  url: siteUrl,
  codeRepository: "https://github.com/mrrifat/Zinq-Mail",
  license: "https://www.gnu.org/licenses/agpl-3.0.html",
  author: {
    "@type": "Person",
    name: "Md Rokonuzzaman Rifat",
    url: "https://github.com/mrrifat",
  },
};

export const viewport: Viewport = {
  themeColor: "#11151B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col font-sans bg-[#F7F8F4] text-[#11151B] dark:bg-[#0D1014] dark:text-[#EEF1EA]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <PwaManager />
        {children}
      </body>
    </html>
  );
}
