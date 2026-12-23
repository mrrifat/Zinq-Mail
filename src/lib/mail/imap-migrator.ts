import net from "node:net";
import tls from "node:tls";
import { getDb } from "../db";
import { getBlobStorage } from "../storage/blob";
import { assertPublicHostAsync } from "../ssrf";
import { importRawEmlMessage, mapRemoteFolderToZinq } from "./importer";

export interface ImapProviderPreset {
  id: "google" | "m365" | "zoho" | "cpanel" | "imap";
  label: string;
  host: string;
  port: number;
  secure: boolean;
  hint: string;
}

export const IMAP_PROVIDER_PRESETS: ImapProviderPreset[] = [
  {
    id: "google",
    label: "Google Workspace / Gmail",
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    hint: "Enable IMAP in Gmail settings and use a 16-character Google App Password.",
  },
  {
    id: "m365",
    label: "Microsoft 365",
    host: "outlook.office365.com",
    port: 993,
    secure: true,
    hint: "Sign in with Microsoft. Passwords no longer work for Microsoft 365 mail import.",
  },
  {
    id: "zoho",
    label: "Zoho Mail",
    host: "imap.zoho.com",
    port: 993,
    secure: true,
    hint: "Enable IMAP access in Zoho Mail Settings and use an App Password if 2FA is active.",
  },
  {
    id: "cpanel",
    label: "cPanel / Roundcube / Custom IMAP",
    host: "",
    port: 993,
    secure: true,
    hint: "Use your existing mail server hostname (e.g. mail.yourdomain.com) on port 993.",
  },
];

interface ParsedResponse {
  lines: string[];
  literals: Buffer[];
  status: "OK" | "NO" | "BAD";
  statusLine: string;
}

class SimpleImapClient {
  private socket!: net.Socket;
  private rxBuffer = Buffer.alloc(0);
  private tagCounter = 0;
  private waiter: (() => void) | null = null;
  /** Set once the connection can no longer be used; the caller has to reconnect. */
  closed = false;

  async connect(host: string, port: number, secure: boolean): Promise<void> {
    await assertPublicHostAsync(host);
    await new Promise<void>((resolve, reject) => {
      const onErr = (err: Error) => reject(err);
      if (secure) {
        this.socket = tls.connect(
          {
            host,
            port,
            rejectUnauthorized: process.env.ZINQ_ALLOW_PRIVATE_FETCH !== "true",
          },
          () => resolve()
        );
      } else {
        this.socket = net.createConnection({ host, port }, () => resolve());
      }
      // Stays attached: a socket error without a listener would stop the whole server.
      this.socket.on("error", onErr);
      this.socket.on("close", () => {
        this.closed = true;
      });
      this.socket.setTimeout(30000);
    });

    this.socket.on("data", (chunk: Buffer) => {
      this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
      if (this.waiter) {
        const fn = this.waiter;
        this.waiter = null;
        fn();
      }
    });

    // Wait for greeting line
    await this.readUntilTagged(null);
  }

  private async waitMore(): Promise<void> {
    if (this.closed) throw new Error("IMAP connection closed");
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        this.socket.off("close", onClose);
        // A late answer would be read as the reply to the next command.
        this.closed = true;
        this.socket.destroy();
        reject(new Error("IMAP server response timeout"));
      }, 25000);

      const onClose = () => {
        clearTimeout(timer);
        this.waiter = null;
        reject(new Error("IMAP connection closed"));
      };

      this.socket.once("close", onClose);
      this.waiter = () => {
        clearTimeout(timer);
        this.socket.off("close", onClose);
        resolve();
      };
    });
  }

  private async readLine(): Promise<string> {
    while (true) {
      const idx = this.rxBuffer.indexOf("\n");
      if (idx !== -1) {
        const line = this.rxBuffer
          .subarray(0, idx + 1)
          .toString("utf8")
          .replace(/\r?\n$/, "");
        this.rxBuffer = this.rxBuffer.subarray(idx + 1);
        return line;
      }
      await this.waitMore();
    }
  }

  private async readExact(bytes: number): Promise<Buffer> {
    while (this.rxBuffer.length < bytes) {
      await this.waitMore();
    }
    const out = Buffer.from(this.rxBuffer.subarray(0, bytes));
    this.rxBuffer = this.rxBuffer.subarray(bytes);
    return out;
  }

  private async readUntilTagged(tag: string | null): Promise<ParsedResponse> {
    const lines: string[] = [];
    const literals: Buffer[] = [];

    while (true) {
      const line = await this.readLine();
      const litMatch = line.match(/\{(\d+)\}$/);
      if (litMatch) {
        const size = Number(litMatch[1]);
        const litBuf = await this.readExact(size);
        literals.push(litBuf);
        lines.push(line);
        // Read trailing line after literal
        const after = await this.readLine();
        if (after) lines.push(after);
        continue;
      }

      if (tag === null) {
        // Greeting only needs one untagged line
        return { lines: [line], literals, status: "OK", statusLine: line };
      }

      // A refused token sign-in can come as "+ <details>"; an empty line gets the final answer.
      if (line.startsWith("+")) {
        this.socket.write("\r\n");
        continue;
      }

      if (line.startsWith(`${tag} `)) {
        const rest = line.slice(tag.length + 1);
        const status = rest.startsWith("OK")
          ? "OK"
          : rest.startsWith("NO")
            ? "NO"
            : "BAD";
        return { lines, literals, status, statusLine: line };
      }
      lines.push(line);
    }
  }

  async command(cmd: string): Promise<ParsedResponse> {
    if (this.closed) throw new Error("IMAP connection closed");
    const tag = `m${++this.tagCounter}`;
    this.socket.write(`${tag} ${cmd}\r\n`);
    return this.readUntilTagged(tag);
  }

  async close() {
    if (!this.socket) return;
    try {
      if (!this.closed) await this.command("LOGOUT");
    } catch {
      // ignore
    }
    this.closed = true;
    this.socket.destroy();
  }
}

function quoteImap(str: string): string {
  return `"${str.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function parseListFolders(lines: string[]): string[] {
  const folders: string[] = [];
  for (const line of lines) {
    if (!line.startsWith("* LIST ")) continue;
    if (/\\Noselect/i.test(line)) continue;
    const match = line.match(/"([^"]+)"\s*$/) || line.match(/\s(\S+)\s*$/);
    if (match?.[1]) {
      folders.push(match[1]);
    }
  }
  return Array.from(new Set(folders));
}

/** Exchange lists its calendar, contacts and similar folders over IMAP; they hold no mail. */
export function isExchangeNonMailFolder(folder: string): boolean {
  return /^(calendar|contacts|tasks|journal|notes|outbox|sync issues)(\/|$)/i.test(folder);
}

/** Base64 sign-in line for SASL XOAUTH2. */
export function xoauth2(username: string, accessToken: string): string {
  return Buffer.from(`user=${username}\x01auth=Bearer ${accessToken}\x01\x01`).toString("base64");
}

function microsoftRefusal(mailbox: string, statusLine: string): string {
  const reason = statusLine.replace(/^\S+\s+/, "").slice(0, 200);
  return `Microsoft did not open ${mailbox}. Check that you signed in as this mailbox, or as an admin with full access to it, and that IMAP is on for it. For a company account that is in the Microsoft 365 admin center (Active users > the person > Mail > Manage email apps); for Outlook.com it is in Settings > Mail > Forwarding and IMAP. Microsoft's answer: ${reason}`;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type RunImapMigrationInput = {
  jobId: string;
  /** Waits between reconnect attempts, in milliseconds. */
  retryDelays?: number[];
} & (
  | { password: string }
  /** Microsoft 365: gives an access token that is valid now. */
  | { getAccessToken: () => Promise<string> }
);

/**
 * Runs or resumes an IMAP migration job from `cursor_state` in `migration_jobs`.
 */
export async function runImapMigration(input: RunImapMigrationInput): Promise<void> {
  const db = getDb();
  const blob = getBlobStorage();

  const job = db
    .prepare("SELECT * FROM migration_jobs WHERE id = ?")
    .get(input.jobId) as
    | {
        id: string;
        user_id: string;
        host: string;
        port: number;
        secure: number;
        username: string;
        cursor_state: string;
        imported_messages: number;
        skipped_messages: number;
        failed_messages: number;
      }
    | undefined;

  if (!job) throw new Error("Migration job not found");

  let cursor: Record<string, number> = {};
  try {
    cursor = JSON.parse(job.cursor_state || "{}") as Record<string, number>;
  } catch {
    cursor = {};
  }

  db.prepare(
    `UPDATE migration_jobs
     SET status = 'running', last_error = '', updated_at = datetime('now')
     WHERE id = ?`
  ).run(job.id);

  const usesToken = "getAccessToken" in input;
  const retryDelays = input.retryDelays ?? [2000, 10000, 30000];
  let client = new SimpleImapClient();
  let selectedFolder = "";

  const signIn = async () => {
    client = new SimpleImapClient();
    await client.connect(job.host, job.port, Boolean(job.secure));
    const loginRes = await client.command(
      usesToken
        ? `AUTHENTICATE XOAUTH2 ${xoauth2(job.username, await input.getAccessToken())}`
        : `LOGIN ${quoteImap(job.username)} ${quoteImap(input.password)}`
    );
    if (loginRes.status !== "OK") {
      throw new Error(
        usesToken ? microsoftRefusal(job.username, loginRes.statusLine) : `IMAP login failed: ${loginRes.statusLine}`
      );
    }
  };

  /**
   * Sends a command and survives a dropped connection (long imports get cut
   * off) and Exchange asking us to slow down. Throws when it can't recover, so
   * the import stops at its last checkpoint instead of skipping messages.
   */
  const send = async (cmd: string): Promise<ParsedResponse> => {
    for (let attempt = 0; ; attempt++) {
      try {
        if (client.closed) {
          await client.close();
          await signIn();
          if (selectedFolder) {
            const again = await client.command(`SELECT ${quoteImap(selectedFolder)}`);
            if (again.status !== "OK") throw new Error(`Could not reopen folder ${selectedFolder}`);
          }
        }
        const res = await client.command(cmd);
        const backoff = res.status !== "OK" && res.statusLine.match(/throttled.*?backoff time:\s*(\d+)/i);
        if (!backoff || attempt >= retryDelays.length) return res;
        await sleep(Math.min(Number(backoff[1]), 60000));
      } catch (err) {
        if (!client.closed || attempt >= retryDelays.length) throw err;
        await sleep(retryDelays[attempt]);
      }
    }
  };

  try {
    await signIn();

    const listRes = await send('LIST "" "*"');
    if (listRes.status !== "OK") {
      throw new Error(
        usesToken ? microsoftRefusal(job.username, listRes.statusLine) : `Could not list folders: ${listRes.statusLine}`
      );
    }
    const remoteFolders = parseListFolders(listRes.lines).filter(
      (f) => !usesToken || !isExchangeNonMailFolder(f)
    );
    db.prepare(
      "UPDATE migration_jobs SET total_folders = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(remoteFolders.length, job.id);

    let imported = job.imported_messages;
    let skipped = job.skipped_messages;
    let failed = job.failed_messages;
    let completedFolders = 0;

    // First pass or per-folder import
    for (const remoteFolder of remoteFolders) {
      const currentStatus = db
        .prepare("SELECT status FROM migration_jobs WHERE id = ?")
        .get(job.id) as { status: string } | undefined;
      if (currentStatus?.status === "paused") {
        await client.close();
        return;
      }

      selectedFolder = "";
      const selRes = await send(`SELECT ${quoteImap(remoteFolder)}`);
      if (selRes.status !== "OK") {
        completedFolders++;
        continue;
      }
      selectedFolder = remoteFolder;

      const searchRes = await send("UID SEARCH ALL");
      const searchLine = searchRes.lines.find((l) => l.startsWith("* SEARCH"));
      const allUids = searchLine
        ? searchLine
            .replace("* SEARCH", "")
            .trim()
            .split(/\s+/)
            .map(Number)
            .filter((n) => !Number.isNaN(n) && n > 0)
            .sort((a, b) => a - b)
        : [];

      const lastUid = cursor[remoteFolder] || 0;
      const pendingUids = allUids.filter((u) => u > lastUid);

      if (pendingUids.length > 0) {
        db.prepare(
          "UPDATE migration_jobs SET total_messages = total_messages + ?, updated_at = datetime('now') WHERE id = ?"
        ).run(pendingUids.length, job.id);
      }

      const targetFolder = mapRemoteFolderToZinq(remoteFolder);

      for (const uid of pendingUids) {
        const check = db
          .prepare("SELECT status FROM migration_jobs WHERE id = ?")
          .get(job.id) as { status: string } | undefined;
        if (check?.status === "paused") {
          await client.close();
          return;
        }

        const fetchRes = await send(`UID FETCH ${uid} (FLAGS BODY.PEEK[])`);
        try {
          const rawBuf = fetchRes.literals[0];
          if (rawBuf && rawBuf.length > 0) {
            const flagsLine = fetchRes.lines.join(" ");
            const isRead = /\\Seen/i.test(flagsLine);
            const isStarred = /\\Flagged/i.test(flagsLine);
            const isAnswered = /\\Answered/i.test(flagsLine);

            const outcome = await importRawEmlMessage(db, blob, {
              userId: job.user_id,
              folder: targetFolder,
              rawBuffer: rawBuf,
              isRead,
              isStarred,
              isAnswered,
            });
            if (outcome === "imported") imported++;
            else skipped++;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }

        cursor[remoteFolder] = uid;
        db.prepare(
          `UPDATE migration_jobs
           SET imported_messages = ?, skipped_messages = ?, failed_messages = ?,
               cursor_state = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(imported, skipped, failed, JSON.stringify(cursor), job.id);
      }

      completedFolders++;
      db.prepare(
        "UPDATE migration_jobs SET completed_folders = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(completedFolders, job.id);
    }

    db.prepare(
      `UPDATE migration_jobs
       SET status = 'completed', completed_folders = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(remoteFolders.length, job.id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "IMAP migration failed";
    db.prepare(
      `UPDATE migration_jobs
       SET status = 'failed', last_error = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(msg, job.id);
  } finally {
    await client.close();
  }
}
