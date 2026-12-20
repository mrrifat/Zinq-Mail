/**
 * Webmail keyboard shortcuts: one list for the inbox's own handler, the "?"
 * overlay and Settings > Keyboard shortcuts, so they can't drift apart.
 */
export interface ShortcutInfo {
  keys: string;
  desc: string;
  group: "Move around" | "Act on mail" | "Go to";
}

export const SHORTCUTS: ShortcutInfo[] = [
  { keys: "j", desc: "Open the next conversation", group: "Move around" },
  { keys: "k", desc: "Open the previous conversation", group: "Move around" },
  { keys: "u", desc: "Back to the list", group: "Move around" },
  { keys: "x", desc: "Select or unselect the open conversation", group: "Move around" },
  { keys: "/", desc: "Search your mail", group: "Move around" },
  { keys: "?", desc: "Show this list", group: "Move around" },
  { keys: "Esc", desc: "Close the message, menu or composer", group: "Move around" },
  { keys: "c", desc: "Write a new message", group: "Act on mail" },
  { keys: "r", desc: "Reply", group: "Act on mail" },
  { keys: "a", desc: "Reply all", group: "Act on mail" },
  { keys: "f", desc: "Forward", group: "Act on mail" },
  { keys: "s", desc: "Star or unstar", group: "Act on mail" },
  { keys: "e", desc: "Archive", group: "Act on mail" },
  { keys: "#", desc: "Move to Trash", group: "Act on mail" },
  { keys: "!", desc: "Report spam", group: "Act on mail" },
  { keys: "v", desc: "Move to a folder", group: "Act on mail" },
  { keys: "l", desc: "Add or remove a label", group: "Act on mail" },
  { keys: "Shift + i", desc: "Mark as read", group: "Act on mail" },
  { keys: "Shift + u", desc: "Mark as unread", group: "Act on mail" },
  { keys: "z", desc: "Undo the last move", group: "Act on mail" },
  { keys: "g then i", desc: "Go to Inbox", group: "Go to" },
  { keys: "g then s", desc: "Go to Starred", group: "Go to" },
  { keys: "g then t", desc: "Go to Sent", group: "Go to" },
  { keys: "g then d", desc: "Go to Drafts", group: "Go to" },
  { keys: "g then a", desc: "Go to All mail", group: "Go to" },
];

/** Second key after "g": which folder it opens. */
export const GO_TO_KEYS: Record<string, "inbox" | "starred" | "sent" | "drafts" | "all"> = {
  i: "inbox",
  s: "starred",
  t: "sent",
  d: "drafts",
  a: "all",
};
