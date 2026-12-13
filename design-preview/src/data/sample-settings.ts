// Sample values for the Settings mockup. Nothing here is saved to a server.

export type SettingRow = {
  key: string;
  title: string;
  hint: string;
  /** A boolean shows a switch, a string with options shows a choice, a string alone shows a text field. */
  initial: string | boolean;
  options?: string[];
};

export const settingRows: Record<string, SettingRow[]> = {
  Account: [
    { key: "name", title: "Display name", hint: "Shown to people you email.", initial: "Maya Chen" },
    { key: "title", title: "Job title", hint: "Used in your signature and contact card.", initial: "Operations lead" },
    { key: "language", title: "Language", hint: "The language Zinq Mail is shown in.", initial: "English", options: ["English", "Deutsch", "Español", "Français", "বাংলা", "日本語"] },
    { key: "timezone", title: "Time zone", hint: "Used for message times and calendar events.", initial: "Berlin (UTC+1)", options: ["London (UTC+0)", "Berlin (UTC+1)", "Dubai (UTC+4)", "Dhaka (UTC+6)", "Tokyo (UTC+9)", "New York (UTC−5)"] },
    { key: "clock", title: "Time format", hint: "How times are written.", initial: "24 hour", options: ["24 hour", "12 hour"] },
  ],
  Mail: [
    { key: "threads", title: "Conversation view", hint: "Group replies to the same message together.", initial: true },
    { key: "categories", title: "Inbox categories", hint: "Sort incoming mail into Primary, Updates and Promotions.", initial: true },
    { key: "pane", title: "Reading pane", hint: "Where an open message is shown.", initial: "Right", options: ["Right", "Bottom", "Off"] },
    { key: "undo", title: "Undo send", hint: "How long you can take a sent message back.", initial: "10 seconds", options: ["Off", "5 seconds", "10 seconds", "30 seconds"] },
    { key: "reply", title: "Default reply", hint: "What the reply button does when there are several recipients.", initial: "Reply", options: ["Reply", "Reply all"] },
    { key: "advance", title: "After archiving or deleting", hint: "What opens next.", initial: "Next message", options: ["Next message", "Previous message", "Back to the list"] },
    { key: "images", title: "Images from senders", hint: "Remote images can tell a sender that you opened their message.", initial: "Ask first", options: ["Always show", "Ask first", "Never show"] },
    { key: "smart", title: "Suggested replies", hint: "Offer short replies under a message.", initial: true },
    { key: "translate", title: "Offer to translate", hint: "Suggest a translation when a message is in another language.", initial: true },
    { key: "nudges", title: "Follow-up reminders", hint: "Remind you about messages that got no answer after three days.", initial: true },
  ],
  Notifications: [
    { key: "desktop", title: "Desktop notifications", hint: "Show a notification when new mail arrives.", initial: true },
    { key: "notifyFor", title: "Notify me about", hint: "Which messages cause a notification.", initial: "Important only", options: ["All mail", "Important only", "Nothing"] },
    { key: "sound", title: "Sound", hint: "Play a short sound with each notification.", initial: false },
    { key: "badge", title: "Unread count on the tab", hint: "Show the number of unread messages in the browser tab.", initial: true },
    { key: "reminder", title: "Event reminders", hint: "When to remind you about calendar events.", initial: "10 minutes before", options: ["At start time", "5 minutes before", "10 minutes before", "30 minutes before", "1 hour before"] },
    { key: "digest", title: "Morning summary", hint: "One email at 08:00 with what needs your attention.", initial: false },
    { key: "quiet", title: "Quiet hours", hint: "No notifications between 19:00 and 08:00, or at weekends.", initial: true },
  ],
  "Out of office": [
    { key: "oooOn", title: "Automatic reply", hint: "Answer incoming mail while you are away.", initial: false },
    { key: "oooFrom", title: "First day", hint: "The reply starts at 00:00 on this day.", initial: "23 Dec 2026" },
    { key: "oooTo", title: "Last day", hint: "The reply stops at the end of this day.", initial: "3 Jan 2027" },
    { key: "oooContacts", title: "Only reply to my contacts", hint: "Newsletters and unknown senders get no reply.", initial: true },
    { key: "oooDecline", title: "Decline new invitations", hint: "Automatically decline events during this time.", initial: false },
  ],
  Calendar: [
    { key: "weekStart", title: "Week starts on", hint: "The first day in week and month views.", initial: "Sunday", options: ["Sunday", "Monday"] },
    { key: "weekends", title: "Show weekends", hint: "Include Saturday and Sunday in the week view.", initial: true },
    { key: "length", title: "Default event length", hint: "Used when you create a new event.", initial: "30 minutes", options: ["15 minutes", "30 minutes", "45 minutes", "60 minutes"] },
    { key: "hours", title: "Working hours", hint: "Guests see when you are outside these hours.", initial: "09:00 to 17:30" },
    { key: "video", title: "Add a video link", hint: "Attach a call link to every event with guests.", initial: true },
    { key: "invites", title: "Invitations from mail", hint: "Add invitations you receive to your calendar automatically.", initial: "From contacts", options: ["Always", "From contacts", "Never"] },
  ],
  "Addresses and domain": [
    { key: "forward", title: "Forward a copy to", hint: "Leave empty to keep mail only in Zinq Mail.", initial: "" },
    { key: "catchAll", title: "Catch-all address", hint: "Deliver mail for unknown addresses on your domain to you.", initial: false },
    { key: "plus", title: "Plus addressing", hint: "Receive mail sent to maya+anything@acme.studio.", initial: true },
  ],
  Security: [
    { key: "twoStep", title: "Two-step verification", hint: "Ask for a code from your phone when you sign in.", initial: true },
    { key: "alerts", title: "Sign-in alerts", hint: "Email you when a new device signs in.", initial: true },
    { key: "recovery", title: "Recovery email", hint: "Used if you lose access to your account.", initial: "maya.chen@personal.example" },
    { key: "phishing", title: "Warn about suspicious senders", hint: "Flag messages that fail sender checks or imitate a contact.", initial: true },
    { key: "encrypt", title: "Encrypt outgoing mail", hint: "Use end-to-end encryption when the recipient supports it.", initial: false },
  ],
  Storage: [
    { key: "trash", title: "Empty trash automatically", hint: "How long deleted messages are kept.", initial: "After 30 days", options: ["After 7 days", "After 30 days", "Never"] },
    { key: "spam", title: "Empty spam automatically", hint: "How long spam is kept.", initial: "After 30 days", options: ["After 7 days", "After 30 days", "Never"] },
  ],
  "Keyboard shortcuts": [
    { key: "shortcuts", title: "Keyboard shortcuts", hint: "Work through your inbox without the mouse.", initial: true },
  ],
};

export const rules = [
  { name: "Invoices to the Invoices label", when: "Subject contains “invoice” or “receipt”", then: "Add label Invoices", on: true },
  { name: "Team updates", when: "From anyone at acme.studio", then: "Add label Team", on: true },
  { name: "Newsletters out of the inbox", when: "Message has an unsubscribe link", then: "Move to Archive, mark as read", on: false },
  { name: "Clients first", when: "From a contact in Clients", then: "Mark as important, notify me", on: true },
];

export const templates = [
  { name: "Meeting follow-up", preview: "Thanks for your time today. Here is a short summary of what we agreed…", body: "Hi,\n\nThanks for your time today. Here is a short summary of what we agreed:\n\n1. \n2. \n3. \n\nTell me if I missed anything.\n\nBest regards,\nMaya" },
  { name: "Invoice reminder", preview: "A friendly reminder that the invoice below is due soon…", body: "Hi,\n\nA friendly reminder that the invoice below is due soon. If it is already paid, please ignore this message.\n\nInvoice number: \nDue date: \n\nBest regards,\nMaya" },
  { name: "Intro call", preview: "Happy to connect. Would one of these times work for a 30 minute call…", body: "Hi,\n\nHappy to connect. Would one of these times work for a 30 minute call?\n\nTuesday 10:00\nWednesday 14:00\n\nBest regards,\nMaya" },
];

export const aliases = [
  { address: "maya@acme.studio", note: "Primary address" },
  { address: "m.chen@acme.studio", note: "Alias" },
  { address: "hello@acme.studio", note: "Alias, shared with Omar Haddad" },
];

export const dnsChecks = ["MX", "SPF", "DKIM", "DMARC"];

export const sessions = [
  { device: "MacBook Pro, Chrome", place: "Berlin, Germany", when: "This device" },
  { device: "iPhone 16, Zinq Mail app", place: "Berlin, Germany", when: "Active 2 hours ago" },
  { device: "Windows PC, Edge", place: "Munich, Germany", when: "Active 6 days ago" },
];

export const passkeys = [
  { name: "MacBook Pro Touch ID", added: "Added 4 Mar 2026" },
  { name: "iPhone 16", added: "Added 12 Sep 2026" },
];

export const storageParts = [
  { name: "Mail", size: "7.4 MB", share: 62, color: 2 },
  { name: "Attachments", size: "3.9 MB", share: 32, color: 6 },
  { name: "Trash", size: "0.7 MB", share: 6, color: 4 },
];

export const shortcuts = [
  { keys: ["C"], action: "New message" },
  { keys: ["R"], action: "Reply" },
  { keys: ["A"], action: "Reply all" },
  { keys: ["F"], action: "Forward" },
  { keys: ["E"], action: "Archive" },
  { keys: ["#"], action: "Delete" },
  { keys: ["S"], action: "Star" },
  { keys: ["B"], action: "Snooze" },
  { keys: ["/"], action: "Search" },
  { keys: ["G", "I"], action: "Go to Inbox" },
  { keys: ["Ctrl", "Enter"], action: "Send" },
  { keys: ["Ctrl", "K"], action: "Open command menu" },
];
