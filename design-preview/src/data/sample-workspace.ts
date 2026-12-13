// Sample content for the Calendar, Contacts and Shared inbox mockups. Nothing here comes from a server.

export const ME = "Maya Chen";
export const team = ["Maya Chen", "Jonas Weber", "Sara Lindqvist", "Omar Haddad", "Tomás Rivera"];

export type Contact = {
  id: number;
  name: string;
  role: string;
  company: string;
  email: string;
  phone: string;
  location: string;
  group: "Team" | "Clients" | "Vendors";
  favorite: boolean;
  note: string;
  threads: { subject: string; date: string }[];
};

export const contacts: Contact[] = [
  { id: 1, name: "Priya Natarajan", role: "Head of Operations", company: "Northbridge", email: "priya@northbridge.io", phone: "+44 20 7946 0112", location: "London, UK", group: "Clients", favorite: true, note: "Prefers a short written summary after every call. Kickoff is on Tuesday.", threads: [{ subject: "Signed contract + kickoff next Tuesday", date: "Today" }, { subject: "Scope and timeline, final version", date: "8 Dec" }] },
  { id: 2, name: "Jonas Weber", role: "Head of People", company: "Acme Studio", email: "jonas@acme.studio", phone: "+49 30 5550 0142", location: "Berlin, Germany", group: "Team", favorite: true, note: "Owns the Q1 hiring plan. Out of office from 23 December.", threads: [{ subject: "Q1 hiring plan: 6 new people", date: "Today" }, { subject: "Interview panel for the senior designer", date: "4 Dec" }] },
  { id: 3, name: "Lena Hoffmann", role: "Brand designer", company: "Hoffmann Studio", email: "lena@hoffmann.design", phone: "+49 89 5550 0177", location: "Munich, Germany", group: "Vendors", favorite: false, note: "Delivers logo files as SVG and PDF. Invoices at the end of each month.", threads: [{ subject: "Final logo files + brand guide", date: "Yesterday" }] },
  { id: 4, name: "Sara Lindqvist", role: "Support lead", company: "Acme Studio", email: "sara@acme.studio", phone: "+46 8 5550 0131", location: "Stockholm, Sweden", group: "Team", favorite: false, note: "Runs the support inbox review every Thursday.", threads: [{ subject: "Support inbox: response times in November", date: "2 Dec" }] },
  { id: 5, name: "Omar Haddad", role: "Account executive", company: "Acme Studio", email: "omar@acme.studio", phone: "+971 4 555 0164", location: "Dubai, UAE", group: "Team", favorite: false, note: "Handles demo requests that arrive in the sales inbox.", threads: [{ subject: "Pipeline review for December", date: "1 Dec" }] },
  { id: 6, name: "Tomás Rivera", role: "Finance manager", company: "Acme Studio", email: "tomas@acme.studio", phone: "+34 91 555 0119", location: "Madrid, Spain", group: "Team", favorite: false, note: "Needs payroll sign-off by Friday noon.", threads: [{ subject: "Payroll sign-off for December", date: "9 Dec" }] },
  { id: 7, name: "Aiko Tanaka", role: "Product manager", company: "Brightside Health", email: "aiko@brightside.health", phone: "+81 3 5550 0188", location: "Tokyo, Japan", group: "Clients", favorite: true, note: "Interested in the team plan. Asked for a demo next week.", threads: [{ subject: "Demo request for next week", date: "Fri" }] },
  { id: 8, name: "Daniel Okafor", role: "Chief technology officer", company: "Kestrel Logistics", email: "daniel@kestrel-logistics.com", phone: "+234 1 555 0126", location: "Lagos, Nigeria", group: "Clients", favorite: false, note: "Quarterly review on Thursday. Send the usage report one day before.", threads: [{ subject: "Quarterly review agenda", date: "10 Dec" }] },
  { id: 9, name: "Emma Dubois", role: "Marketing director", company: "Maison Verre", email: "emma@maisonverre.fr", phone: "+33 1 55 50 01 53", location: "Paris, France", group: "Clients", favorite: false, note: "Comparing plans for a team of 40.", threads: [{ subject: "Pricing for 40 seats", date: "Thu" }] },
  { id: 10, name: "Ravi Menon", role: "Solutions engineer", company: "Cloudharbor", email: "ravi@cloudharbor.io", phone: "+91 80 5550 0190", location: "Bengaluru, India", group: "Vendors", favorite: false, note: "Contact for hosting and domain questions.", threads: [{ subject: "Refund for duplicate charge", date: "3 Dec" }] },
  { id: 11, name: "Hannah Schmidt", role: "Accountant", company: "Schmidt & Partner", email: "hannah@schmidt-partner.de", phone: "+49 40 5550 0105", location: "Hamburg, Germany", group: "Vendors", favorite: false, note: "Sends the VAT report in the first week of each quarter.", threads: [{ subject: "Invoice 2026-118 shows wrong VAT", date: "Wed" }] },
  { id: 12, name: "Lucas Almeida", role: "Founder", company: "Almeida Coffee", email: "lucas@almeidacoffee.com", phone: "+351 21 555 0147", location: "Lisbon, Portugal", group: "Clients", favorite: false, note: "New customer since November. Three people on the account.", threads: [{ subject: "How do I add a teammate?", date: "Tue" }] },
];

export const calendars = [
  { name: "Work", color: 2 },
  { name: "Team", color: 6 },
  { name: "Personal", color: 1 },
  { name: "Holidays", color: 5 },
];

export type CalendarEvent = {
  id: number;
  title: string;
  /** Day of December 2026. */
  date: number;
  start: number;
  end: number;
  calendar: string;
  location?: string;
  guests: string[];
  note?: string;
  allDay?: boolean;
};

const standup = (id: number, date: number): CalendarEvent => ({ id, title: "Team standup", date, start: 9, end: 9.5, calendar: "Team", location: "Video call", guests: team });

export const events: CalendarEvent[] = [
  { id: 1, title: "Week planning", date: 13, start: 11, end: 12, calendar: "Personal", guests: [] },
  standup(2, 14),
  { id: 3, title: "Northbridge kickoff prep", date: 14, start: 10, end: 11, calendar: "Work", location: "Focus room", guests: ["Omar Haddad"], note: "Go through the signed scope and agree on who presents what." },
  { id: 4, title: "Interview: senior designer", date: 14, start: 14, end: 15, calendar: "Work", location: "Video call", guests: ["Jonas Weber"] },
  standup(5, 15),
  { id: 6, title: "Kickoff with Northbridge", date: 15, start: 10, end: 11.5, calendar: "Work", location: "Video call", guests: ["Priya Natarajan", "Omar Haddad"], note: "Agenda: goals, timeline, weekly check-in and next steps." },
  { id: 7, title: "Lunch with Aiko", date: 15, start: 13, end: 14, calendar: "Personal", location: "Café Luise", guests: ["Aiko Tanaka"] },
  { id: 8, title: "Brand refresh review", date: 15, start: 15.5, end: 16.5, calendar: "Work", location: "Studio", guests: ["Lena Hoffmann"] },
  standup(9, 16),
  { id: 10, title: "Q1 hiring plan", date: 16, start: 11, end: 12, calendar: "Team", location: "Meeting room 2", guests: ["Jonas Weber", "Tomás Rivera"], note: "Decide on the six roles and the budget for each." },
  { id: 11, title: "Yoga", date: 16, start: 16, end: 17, calendar: "Personal", guests: [] },
  standup(12, 17),
  { id: 13, title: "Support inbox review", date: 17, start: 10, end: 10.75, calendar: "Team", location: "Video call", guests: ["Sara Lindqvist"] },
  { id: 14, title: "Kestrel quarterly review", date: 17, start: 13.5, end: 15, calendar: "Work", location: "Video call", guests: ["Daniel Okafor", "Omar Haddad"] },
  standup(15, 18),
  { id: 16, title: "Payroll sign-off", date: 18, start: 11, end: 12, calendar: "Work", guests: ["Tomás Rivera"] },
  { id: 17, title: "Team retro", date: 18, start: 15, end: 16, calendar: "Team", location: "Meeting room 1", guests: team },
  { id: 18, title: "Farmers market", date: 19, start: 10, end: 12, calendar: "Personal", guests: [] },
  { id: 19, title: "Board update", date: 3, start: 10, end: 11, calendar: "Work", guests: [] },
  { id: 20, title: "Dentist", date: 8, start: 8.5, end: 9.5, calendar: "Personal", guests: [] },
  { id: 21, title: "Holiday party", date: 22, start: 17, end: 20, calendar: "Team", location: "Rooftop", guests: team },
  { id: 22, title: "Christmas Eve", date: 24, start: 0, end: 24, calendar: "Holidays", guests: [], allDay: true },
  { id: 23, title: "Christmas Day", date: 25, start: 0, end: 24, calendar: "Holidays", guests: [], allDay: true },
  { id: 24, title: "Year-end close", date: 28, start: 9, end: 12, calendar: "Work", guests: ["Tomás Rivera"] },
  { id: 25, title: "New Year's Eve", date: 31, start: 0, end: 24, calendar: "Holidays", guests: [], allDay: true },
];

export const sharedInboxes = [
  { name: "Support", address: "support@acme.studio", color: 2, members: ["Sara Lindqvist", "Maya Chen", "Jonas Weber"] },
  { name: "Sales", address: "sales@acme.studio", color: 1, members: ["Omar Haddad", "Maya Chen"] },
  { name: "Billing", address: "billing@acme.studio", color: 4, members: ["Tomás Rivera", "Maya Chen"] },
];

export type SharedMessage = { from: string; kind: "customer" | "reply" | "note"; text: string; time: string };

export type SharedThread = {
  id: number;
  inbox: string;
  customer: string;
  email: string;
  subject: string;
  time: string;
  status: "Open" | "Waiting" | "Closed";
  assignee?: string;
  viewing?: string;
  messages: SharedMessage[];
};

export const sharedThreads: SharedThread[] = [
  { id: 1, inbox: "Support", customer: "Mia Larsson", email: "mia@larsson.design", subject: "Can't sign in after password reset", time: "11:52", status: "Open", assignee: "Sara Lindqvist", viewing: "Sara Lindqvist", messages: [
    { from: "Mia Larsson", kind: "customer", text: "I reset my password this morning and now the sign-in page says my account is locked. Could you take a look? I need to send an offer before 2 pm.", time: "11:52" },
    { from: "Sara Lindqvist", kind: "note", text: "Account was locked after five failed attempts. I've unlocked it and will confirm with her.", time: "11:58" },
  ] },
  { id: 2, inbox: "Support", customer: "Daniel Okafor", email: "daniel@kestrel-logistics.com", subject: "Export to CSV is missing columns", time: "10:20", status: "Open", messages: [
    { from: "Daniel Okafor", kind: "customer", text: "When I export contacts to CSV, the phone and company columns are empty. The same list looks fine on screen.", time: "10:20" },
  ] },
  { id: 3, inbox: "Support", customer: "Lucas Almeida", email: "lucas@almeidacoffee.com", subject: "How do I add a teammate?", time: "Tue", status: "Waiting", assignee: "Maya Chen", messages: [
    { from: "Lucas Almeida", kind: "customer", text: "We hired a new barista manager. How do I give her a mailbox on our domain?", time: "Tue 09:14" },
    { from: "Maya Chen", kind: "reply", text: "Hi Lucas, open Settings, then Team, and choose Add member. Tell me her name and I can also set it up for you.", time: "Tue 09:40" },
  ] },
  { id: 4, inbox: "Sales", customer: "Emma Dubois", email: "emma@maisonverre.fr", subject: "Pricing for 40 seats", time: "Thu", status: "Open", messages: [
    { from: "Emma Dubois", kind: "customer", text: "We are comparing providers for a team of 40. Do you offer annual billing, and is migration from our current provider included?", time: "Thu 16:05" },
  ] },
  { id: 5, inbox: "Sales", customer: "Aiko Tanaka", email: "aiko@brightside.health", subject: "Demo request for next week", time: "Fri", status: "Open", assignee: "Omar Haddad", messages: [
    { from: "Aiko Tanaka", kind: "customer", text: "Could we book a 30 minute demo next week? Tuesday or Wednesday morning Tokyo time works best.", time: "Fri 08:30" },
    { from: "Omar Haddad", kind: "note", text: "Maya is having lunch with Aiko on Tuesday. I'll propose Wednesday 09:00 JST.", time: "Fri 09:02" },
  ] },
  { id: 6, inbox: "Billing", customer: "Hannah Schmidt", email: "hannah@schmidt-partner.de", subject: "Invoice 2026-118 shows wrong VAT", time: "Wed", status: "Open", assignee: "Tomás Rivera", messages: [
    { from: "Hannah Schmidt", kind: "customer", text: "Invoice 2026-118 lists 19% VAT, but this customer is reverse charge. Could you issue a corrected invoice?", time: "Wed 14:12" },
  ] },
  { id: 7, inbox: "Billing", customer: "Ravi Menon", email: "ravi@cloudharbor.io", subject: "Refund for duplicate charge", time: "3 Dec", status: "Closed", assignee: "Maya Chen", messages: [
    { from: "Ravi Menon", kind: "customer", text: "We were charged twice for November. Can you refund the second payment?", time: "3 Dec 10:01" },
    { from: "Maya Chen", kind: "reply", text: "Hi Ravi, you're right. The second payment is refunded and should reach your account within five working days.", time: "3 Dec 10:37" },
  ] },
];
