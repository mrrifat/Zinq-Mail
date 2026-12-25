import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  serverExternalPackages: [
    "smtp-server",
    "mailparser",
    "nodemailer",
    "mailauth",
    "@aws-sdk/client-s3",
    // Passkey checks break when bundled (minified ASN.1 class names: "Cannot get schema for ... target").
    "@simplewebauthn/server",
    "@node-saml/node-saml",
    "pkijs",
    "asn1js",
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // Attachments set their own, stricter Content-Security-Policy (a
        // header here would replace it), so they get everything but that.
        source: "/api/attachments/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/((?!api/attachments/).*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Browsers only honour this over HTTPS; it stops downgrade attacks.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          // A narrow policy that can't break the app's own scripts: no
          // embedding by other sites, no <base> hijack, no plugins.
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
          },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
