import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { LABEL_PALETTE } from "../labels/palette";
import { ensureExistingMailboxesLabelsReset } from "../labels/schema";

/**
 * Where mail from a folder at the old provider goes in Zinq. Zinq has fixed
 * folders plus labels, so mail from a folder people made themselves goes to
 * Archive with a label that carries the folder's name.
 */
export interface ImportTarget {
  folder: string;
  /** Label for the mail, or "" for the standard folders. */
  label: string;
}

export interface RemoteFolder {
  /** The name exactly as the server sent it, for SELECT and the checkpoint. */
  raw: string;
  delimiter: string;
  /** LIST attributes in lower case, such as "\\sent". */
  flags: string[];
}

/** Same limit as labels made in the app. */
const MAX_LABEL = 48;

const FLAG_FOLDERS: Record<string, string> = {
  "\\sent": "sent",
  "\\drafts": "drafts",
  "\\junk": "spam",
  "\\trash": "trash",
  "\\archive": "archive",
  "\\all": "archive",
  // Views on mail that is stored elsewhere, not folders people made.
  "\\flagged": "archive",
  "\\important": "archive",
};

const NAMED_FOLDERS: Record<string, string> = Object.fromEntries(
  Object.entries({
    sent: ["sent", "sent mail", "sent items", "sent messages", "sent-mail"],
    drafts: ["draft", "drafts"],
    spam: ["junk", "junk e-mail", "junk email", "junk mail", "spam", "bulk mail"],
    trash: ["trash", "bin", "deleted", "deleted items", "deleted messages"],
    archive: ["archive", "archives", "all mail"],
  }).flatMap(([folder, names]) => names.map((name) => [name, folder]))
);

/** Folder names in IMAP use their own encoding for anything but plain ASCII (RFC 3501, 5.1.3). */
export function decodeImapFolderName(raw: string): string {
  return raw.replace(/&([^-]*)-/g, (whole, code: string) => {
    if (!code) return "&";
    if (!/^[A-Za-z0-9+,]+$/.test(code)) return whole;
    const bytes = Buffer.from(code.replace(/,/g, "/"), "base64");
    return bytes.subarray(0, bytes.length & ~1).swap16().toString("utf16le");
  });
}

/** Reads the folders out of the answer to LIST, leaving out names that hold no mail. */
export function parseListFolders(lines: string[]): RemoteFolder[] {
  const found = new Map<string, RemoteFolder>();
  const unquote = (s: string) => s.replace(/\\(["\\])/g, "$1");
  for (const line of lines) {
    const m = line.match(/^\* LIST \(([^)]*)\) (?:"((?:[^"\\]|\\.)*)"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))\s*$/i);
    if (!m) continue;
    const flags = m[1].toLowerCase().split(/\s+/).filter(Boolean);
    if (flags.includes("\\noselect") || flags.includes("\\nonexistent")) continue;
    const raw = m[3] !== undefined ? unquote(m[3]) : m[4];
    if (raw && !found.has(raw)) found.set(raw, { raw, delimiter: unquote(m[2] || ""), flags });
  }
  return [...found.values()];
}

/** A folder path as a label. The end of a long path says the most, so that part is kept. */
export function folderLabel(path: string[]): string {
  const name = path
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("/");
  const chars = [...name];
  return chars.length > MAX_LABEL ? `…${chars.slice(1 - MAX_LABEL).join("")}` : name;
}

export function importTargetFor(remote: RemoteFolder, all: RemoteFolder[] = []): ImportTarget {
  const flagged = (f: RemoteFolder | undefined) => f?.flags.map((x) => FLAG_FOLDERS[x]).find(Boolean);
  const path = remote.delimiter ? remote.raw.split(remote.delimiter) : [remote.raw];
  const names = path.map(decodeImapFolderName);

  // Many servers keep every folder under INBOX, and Gmail its own under [Gmail].
  const root = names.length > 1 && /^(inbox|\[gmail\]|\[google mail\])$/i.test(names[0]) ? 1 : 0;
  if (names.length === 1 && names[0].toLowerCase() === "inbox") return { folder: "inbox", label: "" };

  const own = flagged(remote);
  if (own) return { folder: own, label: "" };

  const topRaw = path.slice(0, root + 1).join(remote.delimiter);
  const top = flagged(all.find((f) => f.raw === topRaw)) ?? NAMED_FOLDERS[names[root].trim().toLowerCase()];
  if (top && names.length === root + 1) return { folder: top, label: "" };
  // Folders inside Trash or Spam are still trash or spam.
  if (top === "trash" || top === "spam") return { folder: top, label: "" };
  return { folder: top ?? "archive", label: folderLabel(names.slice(root)) };
}

/** Puts the label on a message, making the label in the mailbox when it isn't there yet. */
export function labelImportedMessage(db: DatabaseSync, userId: string, messageId: string, name: string): void {
  // The app clears old starter labels once. That must not happen after this import.
  ensureExistingMailboxesLabelsReset(db);
  const find = () =>
    db
      .prepare("SELECT id FROM labels WHERE user_id = ? AND LOWER(name) = LOWER(?) ORDER BY name LIMIT 1")
      .get(userId, name) as { id: string } | undefined;
  let label = find();
  if (!label) {
    const { c } = db.prepare("SELECT COUNT(*) AS c FROM labels WHERE user_id = ?").get(userId) as { c: number };
    db.prepare("INSERT OR IGNORE INTO labels (id, user_id, name, color) VALUES (?, ?, ?, ?)").run(
      crypto.randomUUID(),
      userId,
      name,
      LABEL_PALETTE[Number(c) % LABEL_PALETTE.length].dot
    );
    label = find();
  }
  if (!label) return;
  db.prepare("INSERT OR IGNORE INTO message_labels (message_id, label_id) VALUES (?, ?)").run(messageId, label.id);
}
