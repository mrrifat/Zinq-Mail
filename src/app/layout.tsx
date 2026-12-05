import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Envelo — Self-Hosted Email Server & Webmail",
    template: "%s | Envelo",
  },
  description:
    "Run email hosting on your own domain with Docker. Envelo bundles an inbound SMTP server, RSA-2048 DKIM signing, live DNS verification, and a modern webmail client.",
  keywords: [
    "self-hosted email server",
    "open source webmail",
    "custom domain email hosting",
    "docker smtp server",
    "dkim spf dmarc webmail",
    "envelo",
  ],
  authors: [
    { name: "Md Rokonuzzaman Rifat", url: "https://github.com/mrrifat" },
  ],
  creator: "Md Rokonuzzaman Rifat",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Envelo — Self-Hosted Email Server & Webmail",
    description:
      "Self-hosted SMTP server and webmail client with custom domain DNS checks, DKIM signing, and SQLite storage.",
    type: "website",
    siteName: "Envelo",
  },
  twitter: {
    card: "summary_large_image",
    title: "Envelo — Self-Hosted Email Server & Webmail",
    description:
      "Self-hosted SMTP server and webmail client with custom domain DNS checks, DKIM signing, and SQLite storage.",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Envelo",
  applicationCategory: "CommunicationApplication",
  operatingSystem: "Linux, macOS, Docker",
  description:
    "Open-source self-hosted email hosting platform and webmail client with built-in SMTP, DKIM signing, and custom domain DNS verification.",
  url: siteUrl,
  codeRepository: "https://github.com/mrrifat/Envelo",
  license: "https://opensource.org/licenses/MIT",
  author: {
    "@type": "Person",
    name: "Md Rokonuzzaman Rifat",
    url: "https://github.com/mrrifat",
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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col font-sans bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
