// Prepared examples only; no DNS, authentication or mail service is queried.
export const domainRecords = [
  { type: "MX", host: "@", value: "10 mail.acme.studio", status: "Ready" },
  { type: "TXT · SPF", host: "@", value: "v=spf1 mx -all", status: "Ready" },
  { type: "TXT · DKIM", host: "zinq._domainkey", value: "v=DKIM1; k=rsa; p=…", status: "Ready" },
  { type: "TXT · DMARC", host: "_dmarc", value: "v=DMARC1; p=quarantine", status: "Ready" },
  { type: "CNAME", host: "autoconfig", value: "mail.acme.studio", status: "Pending" },
];
export const extraSettings = {
  "Compose and reply": {
    intro: "Make every reply feel like yours.",
    items: [
      "Default reply: Reply all",
      "Message format: Rich text",
      "Undo send: 10 seconds",
      "Warn about missing attachments",
      "Signature above quoted text",
    ],
  },
  "Labels and folders": {
    intro: "Give your inbox a structure that fits your work.",
    items: ["Action required", "Clients", "Invoices", "Projects", "Team", "Waiting"],
  },
  "Blocked and safe senders": {
    intro: "Decide who can reach you and who you trust.",
    items: [
      "Blocked: winner@prize-center.example",
      "Safe: @acme.studio",
      "Safe: priya@northbridge.io",
    ],
  },
  "Email apps": {
    intro: "Use Zinq Mail in your favourite email app.",
    items: [
      "IMAP · mail.acme.studio · Port 993 · TLS",
      "SMTP · mail.acme.studio · Port 465 · TLS",
      "App passwords are separate from your sign-in password",
    ],
  },
  "Import and export": {
    intro: "Bring your history with you, or take a copy away.",
    items: [
      "Import mail from another account",
      "Import contacts from a CSV or vCard",
      "Export messages as an MBOX archive",
    ],
  },
  Developers: {
    intro: "Connect your tools to your workspace.",
    items: [
      "JMAP endpoint · https://mail.acme.studio/jmap",
      "API tokens · No active tokens",
      "Webhooks · No subscriptions",
    ],
  },
};
export const kickoffInvite = {
  title: "Northbridge · Q1 kickoff",
  date: "Tuesday, 15 December",
  time: "10:00–10:45 · Berlin time",
  location: "Video call",
  guests: "Priya Natarajan, Maya Chen + 1 guest",
};
