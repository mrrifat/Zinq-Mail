// Sample content for the organisation admin, platform admin, sign-in and status mockups.
// Nothing here comes from a server; every person, company, address and number is made up.

export const org = { name: "Acme Studio", domain: "acme.studio", plan: "Team", seats: 10, pooledGb: 100 };

export type Mailbox = {
  name: string;
  email: string;
  role: "Owner" | "Admin" | "Member";
  usedGb: number;
  quotaGb: number;
  lastSignIn: string;
  status: "Active" | "Invited" | "Suspended";
  twoStep: boolean;
};

export const mailboxes: Mailbox[] = [
  { name: "Maya Chen", email: "maya@acme.studio", role: "Owner", usedGb: 4.2, quotaGb: 15, lastSignIn: "Just now", status: "Active", twoStep: true },
  { name: "Jonas Weber", email: "jonas@acme.studio", role: "Admin", usedGb: 6.8, quotaGb: 15, lastSignIn: "2 hours ago", status: "Active", twoStep: true },
  { name: "Sara Lindqvist", email: "sara@acme.studio", role: "Member", usedGb: 11.9, quotaGb: 15, lastSignIn: "Today, 09:14", status: "Active", twoStep: true },
  { name: "Omar Haddad", email: "omar@acme.studio", role: "Member", usedGb: 2.1, quotaGb: 10, lastSignIn: "Yesterday", status: "Active", twoStep: false },
  { name: "Tomás Rivera", email: "tomas@acme.studio", role: "Member", usedGb: 3.4, quotaGb: 10, lastSignIn: "Yesterday", status: "Active", twoStep: true },
  { name: "Nadia Rahman", email: "nadia@acme.studio", role: "Member", usedGb: 0.6, quotaGb: 10, lastSignIn: "9 Dec", status: "Active", twoStep: false },
  { name: "Felix Braun", email: "felix@acme.studio", role: "Member", usedGb: 0, quotaGb: 10, lastSignIn: "Never", status: "Invited", twoStep: false },
  { name: "Ines Castro", email: "ines@acme.studio", role: "Member", usedGb: 1.3, quotaGb: 10, lastSignIn: "14 Nov", status: "Suspended", twoStep: false },
];

export const setupSteps = [
  { title: "Verify domain", hint: "acme.studio is verified.", done: true },
  { title: "Add DNS records", hint: "MX, SPF, DKIM and DMARC point to Zinq Mail.", done: true },
  { title: "Invite users", hint: "8 mailboxes created.", done: true },
  { title: "Choose plan", hint: "Team plan, billed monthly.", done: true },
  { title: "Import mail", hint: "Bring old mail over from your previous provider.", done: false },
  { title: "Set up phone and desktop apps", hint: "Share the setup guide with your team.", done: false },
];

export const attention = [
  { title: "DMARC record missing on acme.design", hint: "Mail from this domain may land in spam.", section: "Domains" },
  { title: "3 mailboxes have no two-step sign-in", hint: "Omar, Nadia and Ines sign in with a password only.", section: "Security" },
  { title: "1 invitation is still waiting", hint: "Felix Braun was invited 3 days ago.", section: "Mailboxes" },
];

export const adminDomains = [
  { name: "acme.studio", kind: "Primary domain", status: "Verified", checks: { MX: true, SPF: true, DKIM: true, DMARC: true } },
  { name: "acme.design", kind: "Alias domain", status: "Needs attention", checks: { MX: true, SPF: true, DKIM: true, DMARC: false } },
  { name: "acmestudio.co", kind: "Alias domain", status: "Waiting for DNS", checks: { MX: false, SPF: false, DKIM: false, DMARC: false } },
];

export const sharedAddresses = [
  { address: "hello@acme.studio", type: "Alias", deliversTo: "Maya Chen", who: "Anyone" },
  { address: "press@acme.studio", type: "Alias", deliversTo: "Jonas Weber", who: "Anyone" },
  { address: "team@acme.studio", type: "Group", deliversTo: "6 members", who: "Organisation members only" },
  { address: "support@acme.studio", type: "Shared inbox", deliversTo: "3 members", who: "Anyone" },
  { address: "sales@acme.studio", type: "Shared inbox", deliversTo: "2 members", who: "Anyone" },
  { address: "billing@acme.studio", type: "Shared inbox", deliversTo: "2 members", who: "Anyone" },
];

export const sentPerDay = [182, 240, 221, 64, 38, 256, 301, 288, 274, 263, 71, 44, 295, 212];

export const queueItems = [
  { recipient: "accounts@kestrel-logistics.com", subject: "Invoice 2026-131", reason: "Recipient server is busy, retrying", next: "in 4 min" },
  { recipient: "emma@maisonverre.fr", subject: "Pricing for 40 seats", reason: "Greylisted by recipient, retrying", next: "in 11 min" },
  { recipient: "old-address@brightside.health", subject: "Demo follow-up", reason: "Mailbox does not exist", next: "Bounced" },
];

export const quarantine = [
  { id: 1, sender: "billing@paypa1-secure.co", subject: "Your account is limited, confirm now", mailbox: "tomas@acme.studio", reason: "Phishing link", expires: "in 12 days" },
  { id: 2, sender: "hr@acme-studio-payroll.net", subject: "Updated salary sheet.xlsm", mailbox: "jonas@acme.studio", reason: "Unsafe attachment", expires: "in 9 days" },
  { id: 3, sender: "win@lucky-draw.example", subject: "You have been selected", mailbox: "sara@acme.studio", reason: "Spam", expires: "in 6 days" },
  { id: 4, sender: "ceo@acrne.studio", subject: "Urgent wire transfer today", mailbox: "tomas@acme.studio", reason: "Lookalike domain", expires: "in 2 days" },
];

export const traceRows = [
  { time: "12:14", sender: "maya@acme.studio", recipient: "priya@northbridge.io", subject: "Signed contract + kickoff next Tuesday", status: "Delivered" },
  { time: "12:02", sender: "omar@acme.studio", recipient: "emma@maisonverre.fr", subject: "Pricing for 40 seats", status: "Deferred" },
  { time: "11:47", sender: "noreply@stripe.com", recipient: "billing@acme.studio", subject: "Your payout is on the way", status: "Delivered" },
  { time: "11:31", sender: "ceo@acrne.studio", recipient: "tomas@acme.studio", subject: "Urgent wire transfer today", status: "Quarantined" },
  { time: "10:58", sender: "sara@acme.studio", recipient: "old-address@brightside.health", subject: "Demo follow-up", status: "Bounced" },
  { time: "10:20", sender: "lena@hoffmann.design", recipient: "maya@acme.studio", subject: "Final logo files + brand guide", status: "Delivered" },
];

export const auditLog = [
  { who: "Maya Chen", action: "Changed Jonas Weber from Member to Admin", when: "Today, 11:02" },
  { who: "Jonas Weber", action: "Invited felix@acme.studio", when: "10 Dec, 16:40" },
  { who: "Maya Chen", action: "Suspended ines@acme.studio", when: "14 Nov, 09:12" },
  { who: "Maya Chen", action: "Added the domain acme.design", when: "3 Nov, 14:25" },
];

export const securityPolicies = [
  { key: "twoStep", title: "Require two-step sign-in", hint: "Everyone must add a passkey or an authenticator app.", on: false },
  { key: "passkeys", title: "Allow passkeys", hint: "People can sign in with a fingerprint, face or security key.", on: true },
  { key: "appPasswords", title: "Allow app passwords", hint: "Needed for older mail apps that cannot use modern sign-in.", on: true },
  { key: "forwarding", title: "Block automatic forwarding outside the organisation", hint: "Stops mail from being copied to personal accounts.", on: true },
  { key: "scan", title: "Scan attachments for viruses", hint: "Unsafe files go to quarantine instead of the inbox.", on: true },
  { key: "newDevice", title: "Email admins about sign-ins from new countries", hint: "A short notice with the device, place and time.", on: false },
];

// Plan names and monthly prices follow Zinq's own plan list; what each plan includes is made up for this preview.
export const plans = [
  { name: "Solo", price: 4, blurb: "1 mailbox, 10 GB" },
  { name: "Team", price: 19, blurb: "10 mailboxes, 100 GB pooled" },
  { name: "Business", price: 49, blurb: "30 mailboxes, 500 GB pooled" },
  { name: "Scale", price: 149, blurb: "100 mailboxes, 2 TB pooled" },
];

export const invoices = [
  { id: "ZM-2026-12", date: "1 Dec 2026", amount: "$19.00", status: "Paid" },
  { id: "ZM-2026-11", date: "1 Nov 2026", amount: "$19.00", status: "Paid" },
  { id: "ZM-2026-10", date: "1 Oct 2026", amount: "$19.00", status: "Paid" },
];

// ---- Platform admin ----

export const planCounts = [
  { name: "Free", price: 0, orgs: 1840 },
  { name: "Solo", price: 4, orgs: 612 },
  { name: "Team", price: 19, orgs: 398 },
  { name: "Business", price: 49, orgs: 141 },
  { name: "Scale", price: 149, orgs: 37 },
  { name: "Enterprise", price: 499, orgs: 6 },
];

export const mrrByMonth = [14.2, 15.1, 15.9, 17.0, 17.8, 19.1, 20.4, 21.2, 22.6, 23.5, 24.6, 25.4];
export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const signUps = [31, 28, 35, 42, 19, 15, 38, 44, 41, 47, 39, 22, 18, 45, 52, 48, 50, 43, 25, 21, 49, 55, 58, 51, 46, 27, 24, 57, 61, 54];

export type PlatformOrg = {
  name: string;
  domain: string;
  plan: string;
  billing: "Active" | "Trialing" | "Past due" | "Paused";
  mailboxes: number;
  storage: string;
  sentToday: number;
  created: string;
};

export const platformOrgs: PlatformOrg[] = [
  { name: "Acme Studio", domain: "acme.studio", plan: "Team", billing: "Active", mailboxes: 8, storage: "30 GB", sentToday: 212, created: "Mar 2025" },
  { name: "Northbridge", domain: "northbridge.io", plan: "Business", billing: "Active", mailboxes: 27, storage: "214 GB", sentToday: 1480, created: "Jan 2025" },
  { name: "Kestrel Logistics", domain: "kestrel-logistics.com", plan: "Scale", billing: "Active", mailboxes: 84, storage: "1.1 TB", sentToday: 6230, created: "Aug 2024" },
  { name: "Brightside Health", domain: "brightside.health", plan: "Team", billing: "Trialing", mailboxes: 6, storage: "4 GB", sentToday: 95, created: "Dec 2026" },
  { name: "Maison Verre", domain: "maisonverre.fr", plan: "Business", billing: "Trialing", mailboxes: 40, storage: "12 GB", sentToday: 310, created: "Dec 2026" },
  { name: "Almeida Coffee", domain: "almeidacoffee.com", plan: "Solo", billing: "Past due", mailboxes: 1, storage: "2 GB", sentToday: 4, created: "Nov 2026" },
  { name: "Hoffmann Studio", domain: "hoffmann.design", plan: "Solo", billing: "Active", mailboxes: 1, storage: "6 GB", sentToday: 18, created: "Jun 2025" },
  { name: "Cloudharbor", domain: "cloudharbor.io", plan: "Enterprise", billing: "Active", mailboxes: 412, storage: "6.4 TB", sentToday: 28900, created: "Feb 2024" },
  { name: "Schmidt & Partner", domain: "schmidt-partner.de", plan: "Free", billing: "Paused", mailboxes: 2, storage: "0.4 GB", sentToday: 0, created: "Sep 2026" },
];

export const platformUsers = [
  { name: "Maya Chen", email: "maya@acme.studio", org: "Acme Studio", role: "Owner", lastSignIn: "Just now", status: "Active" },
  { name: "Priya Natarajan", email: "priya@northbridge.io", org: "Northbridge", role: "Admin", lastSignIn: "1 hour ago", status: "Active" },
  { name: "Daniel Okafor", email: "daniel@kestrel-logistics.com", org: "Kestrel Logistics", role: "Owner", lastSignIn: "Today, 08:30", status: "Active" },
  { name: "Aiko Tanaka", email: "aiko@brightside.health", org: "Brightside Health", role: "Owner", lastSignIn: "Yesterday", status: "Active" },
  { name: "Lucas Almeida", email: "lucas@almeidacoffee.com", org: "Almeida Coffee", role: "Owner", lastSignIn: "6 Dec", status: "Active" },
  { name: "Hannah Schmidt", email: "hannah@schmidt-partner.de", org: "Schmidt & Partner", role: "Owner", lastSignIn: "2 Oct", status: "Paused" },
  { name: "Ines Castro", email: "ines@acme.studio", org: "Acme Studio", role: "Member", lastSignIn: "14 Nov", status: "Suspended" },
];

export const securityEvents = [
  { text: "5 failed sign-ins for lucas@almeidacoffee.com from a new country", when: "12:03" },
  { text: "daniel@kestrel-logistics.com added a passkey", when: "08:31" },
  { text: "Password reset requested for hannah@schmidt-partner.de", when: "Yesterday" },
];

// Addresses use ranges reserved for documentation.
export const sendingIps = [
  { ip: "203.0.113.14", pool: "Paid pool", stage: 100, sent: 21840, bounced: 0.4, complaints: 0.01, status: "Active" },
  { ip: "203.0.113.15", pool: "Paid pool", stage: 100, sent: 19310, bounced: 0.5, complaints: 0.02, status: "Active" },
  { ip: "203.0.113.31", pool: "Paid pool", stage: 60, sent: 6200, bounced: 0.7, complaints: 0.02, status: "Warming" },
  { ip: "198.51.100.7", pool: "Free pool", stage: 100, sent: 8420, bounced: 1.9, complaints: 0.08, status: "Active" },
  { ip: "198.51.100.9", pool: "Free pool", stage: 25, sent: 900, bounced: 3.6, complaints: 0.21, status: "Paused" },
];

export const recentErrors = [
  { text: "Outbound: 421 too many connections from 198.51.100.9 to a large mailbox provider", count: 148, when: "12:10" },
  { text: "Calendar sync: timeout talking to the database replica", count: 6, when: "11:42" },
  { text: "Inbound: message over the 50 MB size limit rejected", count: 3, when: "10:05" },
];

export const abuseCases = [
  { id: 1, target: "promo@fastdeals.example", reason: "412 spam complaints in one hour", reported: "12:08", status: "Open" },
  { id: 2, target: "Almeida Coffee", reason: "Sign-in attempts from 14 countries", reported: "11:20", status: "Open" },
  { id: 3, target: "info@quick-loans.example", reason: "Phishing page linked in outgoing mail", reported: "Yesterday", status: "Suspended" },
];

export const billingAlerts = [
  { org: "Almeida Coffee", text: "Card declined twice. Mailboxes pause in 5 days.", tone: "bad" },
  { org: "Maison Verre", text: "Trial ends in 3 days, no card on file.", tone: "warn" },
  { org: "Brightside Health", text: "Trial ends in 6 days, card on file.", tone: "info" },
] as const;

export const services = [
  { name: "Webmail", status: "Working", latency: "84 ms", dips: [] as number[] },
  { name: "Receiving mail", status: "Working", latency: "0.4 s", dips: [41] },
  { name: "Sending mail", status: "Slower than usual", latency: "3.1 s", dips: [12, 58, 59] },
  { name: "Phone and desktop apps", status: "Working", latency: "120 ms", dips: [] as number[] },
  { name: "Calendar and contacts", status: "Working", latency: "96 ms", dips: [27] },
  { name: "Search", status: "Working", latency: "140 ms", dips: [] as number[] },
];

export const incidents = [
  { title: "Outgoing mail is slower than usual", when: "Today, 12:10", status: "Looking into it", text: "Some messages to one large provider are delayed by a few minutes. Nothing is lost; delayed mail is retried automatically." },
  { title: "Calendar sync delays", when: "16 Nov", status: "Fixed", text: "Calendar changes took up to ten minutes to appear on phones. Fixed after 38 minutes." },
  { title: "Delayed incoming mail", when: "2 Nov", status: "Fixed", text: "Incoming mail was delayed for 21 minutes during maintenance that ran long." },
];

export const reservedNames = ["admin", "support", "postmaster", "abuse", "security", "billing"];

export const signUpBlocks = [
  { key: "disposable", title: "Block disposable email addresses", hint: "Stops sign-ups that use throwaway recovery addresses.", on: true },
  { key: "pauseFree", title: "Pause new free accounts", hint: "Paid sign-ups continue to work.", on: false },
  { key: "review", title: "Hold risky sign-ups for review", hint: "New accounts that look automated wait for a person to approve them.", on: true },
];

export const STAFF_ROLES = ["Owner", "Support", "Billing ops", "Ops monitor", "Trust and safety"];
export const staffRoleHints: Record<string, string> = {
  Owner: "Full control",
  Support: "Read-only",
  "Billing ops": "Plans and alerts",
  "Ops monitor": "Sending, queue and errors",
  "Trust and safety": "Abuse and suspensions",
};
export const staff = [
  { name: "Md Rokonuzzaman Rifat", email: "rifat@zinq.example", role: "Owner", active: "Just now" },
  { name: "Elena Petrova", email: "elena@zinq.example", role: "Support", active: "20 min ago" },
  { name: "Kwame Mensah", email: "kwame@zinq.example", role: "Ops monitor", active: "1 hour ago" },
  { name: "Yuki Sato", email: "yuki@zinq.example", role: "Trust and safety", active: "Yesterday" },
  { name: "Carla Mendes", email: "carla@zinq.example", role: "Billing ops", active: "9 Dec" },
];
