import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { simpleParser, type AddressObject } from "mailparser";
import { getDb } from "../lib/db";
import { getBlobStorage } from "../lib/storage/blob";
import {
  verifyMailCredentials,
  type AuthenticatedMailUser,
} from "../lib/mail/mail-auth";
import {
  allocateImapUid,
  bumpMailboxModseq,
  ensureMailbox,
  getRawMessageBuffer,
  IMAP_FOLDERS,
  mailEvents,
  normalizeImapFolder,
  notifyMailboxChange,
  type ImapFolderDef,
  type StoredMessageRow,
} from "../lib/mail/imap-store";
import { addStorageUsage } from "../lib/mail/routing";
import { permanentlyDeleteMessage } from "../lib/mail/message-cleanup";
import { scanRawMessage } from "../lib/mail/clamav";
import { readProxyHeader, streamWithPrefix } from "../lib/mail/proxy-protocol";
import { learnFromMove } from "../lib/mail/spam-learn";
import { imapScreenerFilterSql } from "../lib/mail/screener";

export interface ImapServerOptions {
  tls?: { key: Buffer; cert: Buffer } | null;
  secure?: boolean;
  idlePollMs?: number;
  /** Disconnect clients that haven't logged in after this long (default 2 min). */
  preAuthTimeoutMs?: number;
  /** Disconnect logged-in clients silent for this long (default 31 min, RFC 9051 minimum is 30). */
  authTimeoutMs?: number;
  /** Simultaneous connections allowed from one IP address (default 30). */
  maxConnectionsPerIp?: number;
  /**
   * Expect a PROXY protocol v1 line before anything else (mail edge relay).
   * The real client address from that line is used for limits and sign-in logs.
   */
  proxyProtocol?: boolean;
}

// Memory guards: a client must not be able to make the server buffer
// unbounded data, especially before it has logged in.
const MAX_LINE_BYTES = 64 * 1024;
const MAX_LITERAL_BYTES_PRE_AUTH = 8 * 1024;
const MAX_LITERAL_BYTES = 25 * 1024 * 1024;

type ImapState = "NOT_AUTHENTICATED" | "AUTHENTICATED" | "SELECTED" | "LOGOUT";

interface ImapMessageView extends StoredMessageRow {
  seq: number;
}

function formatImapDate(isoOrDate: string | Date): string {
  const d =
    typeof isoOrDate === "string"
      ? new Date(isoOrDate.endsWith("Z") ? isoOrDate : isoOrDate + "Z")
      : isoOrDate;
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const day = String(safe.getUTCDate()).padStart(2, " ");
  const mon = months[safe.getUTCMonth()];
  const yr = safe.getUTCFullYear();
  const hh = String(safe.getUTCHours()).padStart(2, "0");
  const mm = String(safe.getUTCMinutes()).padStart(2, "0");
  const ss = String(safe.getUTCSeconds()).padStart(2, "0");
  return `${day}-${mon}-${yr} ${hh}:${mm}:${ss} +0000`;
}

function messageFlags(msg: StoredMessageRow): string[] {
  const flags: string[] = [];
  if (msg.is_read) flags.push("\\Seen");
  if (msg.is_starred) flags.push("\\Flagged");
  if (msg.is_deleted) flags.push("\\Deleted");
  if (msg.is_answered) flags.push("\\Answered");
  if (msg.folder === "drafts") flags.push("\\Draft");
  return flags;
}

function parseSequenceSet(
  expr: string,
  maxVal: number,
  values?: number[]
): Set<number> {
  const result = new Set<number>();
  if (!expr) return result;
  const maxAllowed = values ? (values[values.length - 1] || 0) : maxVal;

  for (const part of expr.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes(":")) {
      const [rawA, rawB] = trimmed.split(":");
      const a = rawA === "*" ? maxAllowed : Number(rawA);
      const b = rawB === "*" ? maxAllowed : Number(rawB);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      if (values) {
        for (const v of values) {
          if (v >= lo && v <= hi) result.add(v);
        }
      } else {
        for (let i = Math.max(1, lo); i <= Math.min(maxVal, hi); i++) {
          result.add(i);
        }
      }
    } else {
      const n = trimmed === "*" ? maxAllowed : Number(trimmed);
      if (!Number.isNaN(n) && n >= 1) {
        if (values) {
          if (values.includes(n)) result.add(n);
        } else if (n <= maxVal) {
          result.add(n);
        }
      }
    }
  }
  return result;
}

function quoteImapString(s: string): string {
  return `"${(s || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function formatAddressTuple(email: string, name = ""): string {
  const [local = "", domain = ""] = (email || "").split("@");
  const namePart = name ? quoteImapString(name) : "NIL";
  return `(${namePart} NIL ${quoteImapString(local)} ${quoteImapString(domain)})`;
}

function formatAddressList(emailsJson: string): string {
  try {
    const arr = JSON.parse(emailsJson || "[]") as string[];
    if (!arr.length) return "NIL";
    return `(${arr.map((e) => formatAddressTuple(e)).join(" ")})`;
  } catch {
    return "NIL";
  }
}

function tokenizeImapArgs(input: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    while (i < len && input[i] === " ") i++;
    if (i >= len) break;

    if (input[i] === '"') {
      i++;
      let val = "";
      while (i < len && input[i] !== '"') {
        if (input[i] === "\\" && i + 1 < len) {
          i++;
        }
        val += input[i++];
      }
      i++; // closing quote
      tokens.push(val);
    } else if (input[i] === "(") {
      let depth = 1;
      const start = i;
      i++;
      while (i < len && depth > 0) {
        if (input[i] === '"') {
          i++;
          while (i < len && input[i] !== '"') {
            if (input[i] === "\\" && i + 1 < len) i++;
            i++;
          }
        } else if (input[i] === "(") {
          depth++;
        } else if (input[i] === ")") {
          depth--;
        }
        i++;
      }
      tokens.push(input.slice(start, i));
    } else {
      const start = i;
      while (i < len && input[i] !== " ") {
        if (input[i] === "[") {
          while (i < len && input[i] !== "]") i++;
        }
        i++;
      }
      tokens.push(input.slice(start, i));
    }
  }
  return tokens;
}

function splitHeadersAndBody(raw: Buffer): { headers: Buffer; body: Buffer } {
  const idxCrlf = raw.indexOf("\r\n\r\n");
  if (idxCrlf !== -1) {
    return {
      headers: raw.subarray(0, idxCrlf + 2),
      body: raw.subarray(idxCrlf + 4),
    };
  }
  const idxLf = raw.indexOf("\n\n");
  if (idxLf !== -1) {
    return {
      headers: raw.subarray(0, idxLf + 1),
      body: raw.subarray(idxLf + 2),
    };
  }
  return { headers: raw, body: Buffer.alloc(0) };
}

function filterHeaderFields(
  headersBuf: Buffer,
  fields: string[],
  invert: boolean
): Buffer {
  const want = new Set(fields.map((f) => f.toLowerCase()));
  const lines = headersBuf.toString("utf8").split(/\r?\n/);
  const kept: string[] = [];
  let keepCurrent = false;

  for (const line of lines) {
    if (!line) continue;
    if (/^[ \t]/.test(line)) {
      if (keepCurrent) kept.push(line);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) {
      keepCurrent = false;
      continue;
    }
    const name = line.slice(0, colon).trim().toLowerCase();
    const matched = want.has(name);
    keepCurrent = invert ? !matched : matched;
    if (keepCurrent) kept.push(line);
  }

  return Buffer.from(kept.join("\r\n") + "\r\n\r\n", "utf8");
}

function extractAddresses(
  field: AddressObject | AddressObject[] | undefined
): string[] {
  if (!field) return [];
  const list = Array.isArray(field) ? field : [field];
  return list
    .flatMap((obj) => obj.value || [])
    .map((v) => v.address?.toLowerCase() || "")
    .filter(Boolean);
}

class ImapSession {
  private state: ImapState = "NOT_AUTHENTICATED";
  private user: AuthenticatedMailUser | null = null;
  private selectedFolder: ImapFolderDef | null = null;
  private readOnly = false;
  private messages: ImapMessageView[] = [];
  private isTls: boolean;

  // Input buffering & literal state
  private rxBuffer = Buffer.alloc(0);
  private pendingLiteral: {
    lineBefore: string;
    bytesNeeded: number;
    literals: Buffer[];
  } | null = null;
  private processing = false;
  private awaitingAuthPlain = false;
  private authPlainTag = "";
  private authLoginStep: { tag: string; step: "user" | "pass"; user?: string } | null = null;

  // IDLE state
  private idleTag: string | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private idleListener: (() => void) | null = null;
  private idleLastModseq = 0;
  private idleLastCount = 0;

  constructor(
    private socket: net.Socket,
    private readonly options: ImapServerOptions,
    isTls: boolean,
    private readonly clientIp: string | undefined = socket.remoteAddress
  ) {
    this.isTls = isTls;
    this.attachSocketListeners(socket);
    this.armTimeout();
    this.sendLine(`* OK [CAPABILITY ${this.capabilities()}] Zinq Mail IMAP4rev1/2 ready`);
  }

  private capabilities(): string {
    const caps = [
      "IMAP4rev1",
      "IMAP4rev2",
      "IDLE",
      "MOVE",
      "UIDPLUS",
      "SPECIAL-USE",
      "NAMESPACE",
      "LITERAL+",
      "UNSELECT",
      "ID",
    ];
    if (!this.isTls && this.options.tls) {
      caps.push("STARTTLS");
    }
    caps.push("AUTH=PLAIN", "AUTH=LOGIN");
    return caps.join(" ");
  }

  private attachSocketListeners(sock: net.Socket) {
    sock.on("data", (chunk: Buffer) => {
      this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
      void this.processBuffer();
    });
    sock.on("timeout", () => {
      this.sendLine("* BYE Autologout; idle for too long");
      this.disconnect();
    });
    sock.on("error", () => this.cleanup());
    sock.on("close", () => this.cleanup());
  }

  /** Idle timeout: short before login, ~30 minutes after (IDLE clients re-issue every 29). */
  private armTimeout() {
    const ms = this.user
      ? this.options.authTimeoutMs ?? 31 * 60 * 1000
      : this.options.preAuthTimeoutMs ?? 2 * 60 * 1000;
    this.socket.setTimeout(ms);
  }

  private disconnect() {
    this.cleanup();
    this.rxBuffer = Buffer.alloc(0);
    this.pendingLiteral = null;
    this.socket.end();
    this.socket.destroySoon?.();
    setTimeout(() => this.socket.destroy(), 1000).unref();
  }

  private cleanup() {
    this.stopIdle();
    this.state = "LOGOUT";
  }

  private send(data: string | Buffer) {
    if (!this.socket.destroyed) {
      this.socket.write(data);
    }
  }

  private sendLine(line: string) {
    this.send(line + "\r\n");
  }

  private async processBuffer() {
    // One reader at a time: a second "data" event while a command is still
    // running must not start a parallel loop over the same buffer.
    if (this.processing) return;
    this.processing = true;
    try {
      await this.processBufferLoop();
    } finally {
      this.processing = false;
    }
  }

  private async processBufferLoop() {
    while (this.state !== "LOGOUT") {
      if (this.pendingLiteral) {
        if (this.rxBuffer.length < this.pendingLiteral.bytesNeeded) {
          return;
        }
        const litData = this.rxBuffer.subarray(0, this.pendingLiteral.bytesNeeded);
        this.rxBuffer = this.rxBuffer.subarray(this.pendingLiteral.bytesNeeded);
        this.pendingLiteral.literals.push(litData);

        const lineIdx = this.rxBuffer.indexOf("\n");
        if (lineIdx === -1) {
          // Wait for trailing CRLF after literal
          if (this.rxBuffer.length > MAX_LINE_BYTES) {
            this.sendLine("* BYE Command line too long");
            this.disconnect();
          }
          return;
        }
        const restLine = this.rxBuffer.subarray(0, lineIdx + 1).toString("utf8").replace(/\r?\n$/, "");
        this.rxBuffer = this.rxBuffer.subarray(lineIdx + 1);

        const combinedLine = `${this.pendingLiteral.lineBefore} ${restLine}`.trim();
        const literals = this.pendingLiteral.literals;
        this.pendingLiteral = null;

        await this.handleLine(combinedLine, literals);
        continue;
      }

      const nlIdx = this.rxBuffer.indexOf("\n");
      if (nlIdx === -1) {
        if (this.rxBuffer.length > MAX_LINE_BYTES) {
          this.sendLine("* BYE Command line too long");
          this.disconnect();
        }
        return;
      }
      if (nlIdx > MAX_LINE_BYTES) {
        this.sendLine("* BYE Command line too long");
        this.disconnect();
        return;
      }

      const rawLine = this.rxBuffer.subarray(0, nlIdx + 1).toString("utf8").replace(/\r?\n$/, "");
      this.rxBuffer = this.rxBuffer.subarray(nlIdx + 1);

      // Check for IMAP literal suffix {123} or {123+}
      const litMatch = rawLine.match(/\{(\d+)(\+)?\}$/);
      if (litMatch) {
        const size = Number(litMatch[1]);
        const nonSync = Boolean(litMatch[2]);
        const maxLiteral = this.user ? MAX_LITERAL_BYTES : MAX_LITERAL_BYTES_PRE_AUTH;
        if (size > maxLiteral) {
          if (nonSync) {
            // The client is already sending the bytes; we can't skip them safely.
            this.sendLine("* BYE Literal too large");
            this.disconnect();
            return;
          }
          const tag = rawLine.split(" ", 1)[0] || "*";
          this.sendLine(`${tag} NO [TOOBIG] Literal too large`);
          continue;
        }
        if (!nonSync) {
          this.sendLine("+ Ready for literal data");
        }
        this.pendingLiteral = {
          lineBefore: rawLine.slice(0, litMatch.index).trim(),
          bytesNeeded: size,
          literals: [],
        };
        continue;
      }

      await this.handleLine(rawLine, []);
    }
  }

  private loadSelectedMessages(): ImapMessageView[] {
    if (!this.user || !this.selectedFolder) return [];
    const db = getDb();
    ensureMailbox(db, this.user.id, this.selectedFolder.dbFolder);
    // Mail waiting in the Screener stays out of INBOX until it is let in.
    const screenerSql = imapScreenerFilterSql(db, this.user.id, this.selectedFolder.dbFolder);
    const rows = db
      .prepare(
        `SELECT m.* FROM messages m
         WHERE m.user_id = ? AND m.folder = ? AND m.shared_alias_id = ''${screenerSql}
         ORDER BY m.imap_uid ASC`
      )
      .all(this.user.id, this.selectedFolder.dbFolder) as unknown as StoredMessageRow[];

    this.messages = rows.map((r, idx) => ({ ...r, seq: idx + 1 }));
    return this.messages;
  }

  private async handleLine(line: string, literals: Buffer[]) {
    if (!line && !this.awaitingAuthPlain && !this.authLoginStep) return;

    // Handle IDLE DONE
    if (this.idleTag) {
      if (line.trim().toUpperCase() === "DONE") {
        const tag = this.idleTag;
        this.stopIdle();
        this.sendLine(`${tag} OK IDLE terminated`);
      }
      return;
    }

    // Handle AUTHENTICATE PLAIN continuation
    if (this.awaitingAuthPlain) {
      const tag = this.authPlainTag;
      this.awaitingAuthPlain = false;
      this.authPlainTag = "";
      await this.finishAuthPlain(tag, line.trim());
      return;
    }

    // Handle AUTHENTICATE LOGIN continuation
    if (this.authLoginStep) {
      const step = this.authLoginStep;
      const decoded = Buffer.from(line.trim(), "base64").toString("utf8");
      if (step.step === "user") {
        this.authLoginStep = { tag: step.tag, step: "pass", user: decoded };
        this.sendLine("+ UGFzc3dvcmQ6"); // "Password:"
      } else {
        this.authLoginStep = null;
        await this.doLogin(step.tag, step.user || "", decoded);
      }
      return;
    }

    const firstSpace = line.indexOf(" ");
    if (firstSpace === -1) {
      this.sendLine("* BAD Missing command");
      return;
    }
    const tag = line.slice(0, firstSpace);
    const rest = line.slice(firstSpace + 1).trim();
    const secondSpace = rest.indexOf(" ");
    const cmd = (secondSpace === -1 ? rest : rest.slice(0, secondSpace)).toUpperCase();
    const argStr = secondSpace === -1 ? "" : rest.slice(secondSpace + 1).trim();

    try {
      switch (cmd) {
        case "CAPABILITY":
          this.sendLine(`* CAPABILITY ${this.capabilities()}`);
          this.sendLine(`${tag} OK CAPABILITY completed`);
          return;

        case "NOOP":
          if (this.state === "SELECTED") {
            const prevCount = this.messages.length;
            this.loadSelectedMessages();
            if (this.messages.length !== prevCount) {
              this.sendLine(`* ${this.messages.length} EXISTS`);
            }
          }
          this.sendLine(`${tag} OK NOOP completed`);
          return;

        case "ID":
          this.sendLine('* ID ("name" "Zinq Mail" "version" "0.2.0")');
          this.sendLine(`${tag} OK ID completed`);
          return;

        case "LOGOUT":
          this.sendLine("* BYE Zinq Mail IMAP4rev1/2 Server logging out");
          this.sendLine(`${tag} OK LOGOUT completed`);
          this.state = "LOGOUT";
          this.socket.end();
          return;

        case "STARTTLS":
          await this.handleStartTls(tag);
          return;

        case "LOGIN":
          await this.handleLogin(tag, argStr);
          return;

        case "AUTHENTICATE":
          await this.handleAuthenticate(tag, argStr);
          return;
      }

      if (this.state === "NOT_AUTHENTICATED") {
        this.sendLine(`${tag} NO [AUTHENTICATIONFAILED] Authenticate first`);
        return;
      }

      switch (cmd) {
        case "NAMESPACE":
          this.sendLine('* NAMESPACE (("" "/")) NIL NIL');
          this.sendLine(`${tag} OK NAMESPACE completed`);
          return;

        case "LIST":
        case "LSUB":
          this.handleList(tag, cmd, argStr);
          return;

        case "STATUS":
          this.handleStatus(tag, argStr);
          return;

        case "SELECT":
          this.handleSelect(tag, argStr, false);
          return;

        case "EXAMINE":
          this.handleSelect(tag, argStr, true);
          return;

        case "SUBSCRIBE":
        case "UNSUBSCRIBE":
          this.sendLine(`${tag} OK ${cmd} completed`);
          return;

        case "CREATE":
        case "DELETE":
        case "RENAME":
          this.sendLine(`${tag} NO [CANNOT] System folders cannot be modified`);
          return;

        case "APPEND":
          await this.handleAppend(tag, argStr, literals);
          return;

        case "UNSELECT":
          this.selectedFolder = null;
          this.messages = [];
          this.state = "AUTHENTICATED";
          this.sendLine(`${tag} OK UNSELECT completed`);
          return;

        case "CHECK":
          this.sendLine(`${tag} OK CHECK completed`);
          return;

        case "CLOSE":
          if (this.state === "SELECTED" && !this.readOnly) {
            await this.expungeSelected(false);
          }
          this.selectedFolder = null;
          this.messages = [];
          this.state = "AUTHENTICATED";
          this.sendLine(`${tag} OK CLOSE completed`);
          return;

        case "EXPUNGE":
          if (this.state !== "SELECTED" || this.readOnly) {
            this.sendLine(`${tag} NO Select a writable mailbox first`);
            return;
          }
          await this.expungeSelected(true);
          this.sendLine(`${tag} OK EXPUNGE completed`);
          return;

        case "IDLE":
          if (this.state !== "SELECTED" && this.state !== "AUTHENTICATED") {
            this.sendLine(`${tag} NO Not authenticated`);
            return;
          }
          this.startIdle(tag);
          return;

        case "UID":
          await this.handleUidCommand(tag, argStr);
          return;

        case "FETCH":
          if (this.state !== "SELECTED") {
            this.sendLine(`${tag} NO Select a mailbox first`);
            return;
          }
          await this.handleFetch(tag, argStr, false);
          return;

        case "STORE":
          if (this.state !== "SELECTED" || this.readOnly) {
            this.sendLine(`${tag} NO Select a writable mailbox first`);
            return;
          }
          this.handleStore(tag, argStr, false);
          return;

        case "SEARCH":
          if (this.state !== "SELECTED") {
            this.sendLine(`${tag} NO Select a mailbox first`);
            return;
          }
          this.handleSearch(tag, argStr, false);
          return;

        case "COPY":
          if (this.state !== "SELECTED") {
            this.sendLine(`${tag} NO Select a mailbox first`);
            return;
          }
          await this.handleCopyOrMove(tag, argStr, false, false);
          return;

        case "MOVE":
          if (this.state !== "SELECTED" || this.readOnly) {
            this.sendLine(`${tag} NO Select a writable mailbox first`);
            return;
          }
          await this.handleCopyOrMove(tag, argStr, false, true);
          return;

        default:
          this.sendLine(`${tag} BAD Unknown command ${cmd}`);
      }
    } catch (err) {
      console.error("[Zinq IMAP] Command error:", err);
      this.sendLine(`${tag} BAD Internal server error`);
    }
  }

  private async handleStartTls(tag: string) {
    if (this.isTls || !this.options.tls) {
      this.sendLine(`${tag} BAD STARTTLS not available`);
      return;
    }
    this.sendLine(`${tag} OK Begin TLS negotiation now`);
    this.socket.removeAllListeners("data");
    const tlsSock = new tls.TLSSocket(this.socket, {
      isServer: true,
      key: this.options.tls.key,
      cert: this.options.tls.cert,
    });
    this.socket = tlsSock;
    this.isTls = true;
    this.attachSocketListeners(tlsSock);
    this.armTimeout();
  }

  private async handleLogin(tag: string, argStr: string) {
    const args = tokenizeImapArgs(argStr);
    if (args.length < 2) {
      this.sendLine(`${tag} BAD LOGIN requires username and password`);
      return;
    }
    await this.doLogin(tag, args[0], args[1]);
  }

  private async handleAuthenticate(tag: string, argStr: string) {
    const args = tokenizeImapArgs(argStr);
    const mech = (args[0] || "").toUpperCase();
    if (mech === "PLAIN") {
      if (args[1]) {
        await this.finishAuthPlain(tag, args[1]);
      } else {
        this.awaitingAuthPlain = true;
        this.authPlainTag = tag;
        this.sendLine("+");
      }
      return;
    }
    if (mech === "LOGIN") {
      this.authLoginStep = { tag, step: "user" };
      this.sendLine("+ VXNlcm5hbWU6"); // "Username:"
      return;
    }
    this.sendLine(`${tag} NO Unsupported authentication mechanism`);
  }

  private async finishAuthPlain(tag: string, b64: string) {
    const decoded = Buffer.from(b64, "base64").toString("utf8");
    const parts = decoded.split("\0");
    // authzid \0 authcid \0 password
    const username = parts.length >= 3 ? parts[1] : parts[0];
    const password = parts.length >= 3 ? parts[2] : parts[1] || "";
    await this.doLogin(tag, username, password);
  }

  private async doLogin(tag: string, username: string, password: string) {
    const db = getDb();
    const user = await verifyMailCredentials(db, username, password, { service: "imap",
      ip: this.clientIp || undefined,
    });
    if (!user) {
      this.sendLine(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`);
      return;
    }
    this.user = user;
    this.state = "AUTHENTICATED";
    this.armTimeout();
    this.sendLine(`${tag} OK [CAPABILITY ${this.capabilities()}] Logged in`);
  }

  private handleList(tag: string, cmd: "LIST" | "LSUB", argStr: string) {
    const args = tokenizeImapArgs(argStr);
    const pattern = args[1] ?? "*";
    if (pattern === "") {
      this.sendLine(`* ${cmd} (\\Noselect) "/" ""`);
      this.sendLine(`${tag} OK ${cmd} completed`);
      return;
    }
    const regex = new RegExp(
      "^" +
        pattern
          .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/%/g, "[^/]*") +
        "$",
      "i"
    );

    for (const f of IMAP_FOLDERS) {
      if (regex.test(f.imapName)) {
        const attrs = f.attributes.join(" ");
        this.sendLine(`* ${cmd} (${attrs}) "/" ${quoteImapString(f.imapName)}`);
      }
    }
    this.sendLine(`${tag} OK ${cmd} completed`);
  }

  private handleStatus(tag: string, argStr: string) {
    const args = tokenizeImapArgs(argStr);
    if (args.length < 2 || !this.user) {
      this.sendLine(`${tag} BAD Invalid STATUS syntax`);
      return;
    }
    const folderDef = normalizeImapFolder(args[0]);
    if (!folderDef) {
      this.sendLine(`${tag} NO [TRYCREATE] Mailbox does not exist`);
      return;
    }

    const db = getDb();
    const box = ensureMailbox(db, this.user.id, folderDef.dbFolder);
    const stats = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unseen
         FROM messages m
         WHERE m.user_id = ? AND m.folder = ? AND m.shared_alias_id = ''${imapScreenerFilterSql(db, this.user.id, folderDef.dbFolder)}`
      )
      .get(this.user.id, folderDef.dbFolder) as {
      total: number;
      unseen: number | null;
    };

    const requested = args[1]
      .replace(/^\(|\)$/g, "")
      .split(/\s+/)
      .map((s) => s.toUpperCase())
      .filter(Boolean);

    const pairs: string[] = [];
    for (const item of requested) {
      if (item === "MESSAGES") pairs.push(`MESSAGES ${stats.total}`);
      else if (item === "RECENT") pairs.push("RECENT 0");
      else if (item === "UIDNEXT") pairs.push(`UIDNEXT ${box.next_uid}`);
      else if (item === "UIDVALIDITY") pairs.push(`UIDVALIDITY ${box.uidvalidity}`);
      else if (item === "UNSEEN") pairs.push(`UNSEEN ${stats.unseen || 0}`);
    }

    this.sendLine(
      `* STATUS ${quoteImapString(folderDef.imapName)} (${pairs.join(" ")})`
    );
    this.sendLine(`${tag} OK STATUS completed`);
  }

  private handleSelect(tag: string, argStr: string, readOnly: boolean) {
    const args = tokenizeImapArgs(argStr);
    if (!args.length || !this.user) {
      this.sendLine(`${tag} BAD Missing mailbox name`);
      return;
    }
    const folderDef = normalizeImapFolder(args[0]);
    if (!folderDef) {
      this.sendLine(`${tag} NO [TRYCREATE] Mailbox does not exist`);
      return;
    }

    this.selectedFolder = folderDef;
    this.readOnly = readOnly;
    this.state = "SELECTED";

    const db = getDb();
    const box = ensureMailbox(db, this.user.id, folderDef.dbFolder);
    const msgs = this.loadSelectedMessages();
    const firstUnseen = msgs.find((m) => !m.is_read);

    this.sendLine("* FLAGS (\\Seen \\Flagged \\Deleted \\Answered \\Draft)");
    this.sendLine(`* ${msgs.length} EXISTS`);
    this.sendLine("* 0 RECENT");
    if (firstUnseen) {
      this.sendLine(`* OK [UNSEEN ${firstUnseen.seq}] First unseen`);
    }
    this.sendLine(`* OK [UIDVALIDITY ${box.uidvalidity}] UIDs valid`);
    this.sendLine(`* OK [UIDNEXT ${box.next_uid}] Predicted next UID`);
    this.sendLine(
      readOnly
        ? "* OK [PERMANENTFLAGS ()] Read-only"
        : "* OK [PERMANENTFLAGS (\\Seen \\Flagged \\Deleted \\Answered \\Draft \\*)] Limited"
    );
    this.sendLine(
      `${tag} OK [${readOnly ? "READ-ONLY" : "READ-WRITE"}] ${readOnly ? "EXAMINE" : "SELECT"} completed`
    );
  }

  private async handleAppend(tag: string, argStr: string, literals: Buffer[]) {
    if (!this.user) {
      this.sendLine(`${tag} NO Not authenticated`);
      return;
    }
    const args = tokenizeImapArgs(argStr);
    const folderDef = normalizeImapFolder(args[0] || "");
    if (!folderDef) {
      this.sendLine(`${tag} NO [TRYCREATE] Mailbox does not exist`);
      return;
    }
    const rawBuffer = literals[0];
    if (!rawBuffer) {
      this.sendLine(`${tag} BAD APPEND requires message literal`);
      return;
    }

    const flagArg = args.find((a) => a.startsWith("(") && a.endsWith(")")) || "";
    const flagsUpper = flagArg.toUpperCase();
    const isRead = flagsUpper.includes("\\SEEN") ? 1 : 0;
    const isStarred = flagsUpper.includes("\\FLAGGED") ? 1 : 0;
    const isAnswered = flagsUpper.includes("\\ANSWERED") ? 1 : 0;

    const parsed = await simpleParser(rawBuffer);
    const scan = await scanRawMessage(
      rawBuffer,
      (parsed.attachments || []).map((att) => ({ filename: att.filename || "attachment", content: att.content }))
    );
    if (!scan.clean) {
      this.sendLine(
        scan.scannerError
          ? `${tag} NO [UNAVAILABLE] Virus scanner unavailable, try again later`
          : `${tag} NO [ALERT] Message refused: ${scan.signature || "malware found"}`
      );
      return;
    }
    const db = getDb();
    const blob = getBlobStorage();

    // A mail app saving its copy of a message it just sent through Zinq: Zinq
    // already filed it in Sent, so answer with that copy instead of a duplicate.
    if (folderDef.dbFolder === "sent" && parsed.messageId) {
      const existing = db
        .prepare(
          "SELECT imap_uid FROM messages WHERE user_id = ? AND folder = 'sent' AND message_id_header = ? AND imap_uid > 0 LIMIT 1"
        )
        .get(this.user.id, parsed.messageId) as { imap_uid: number } | undefined;
      if (existing) {
        const sentBox = ensureMailbox(db, this.user.id, "sent");
        this.sendLine(`${tag} OK [APPENDUID ${sentBox.uidvalidity} ${existing.imap_uid}] APPEND completed`);
        return;
      }
    }

    const msgId = crypto.randomUUID();
    const rawKey = `raw/${msgId}.eml`;
    await blob.put(rawKey, rawBuffer, "message/rfc822");

    const box = ensureMailbox(db, this.user.id, folderDef.dbFolder);
    const uid = allocateImapUid(db, this.user.id, folderDef.dbFolder);

    const fromEntry = parsed.from?.value?.[0];
    const fromEmail = fromEntry?.address?.toLowerCase() || this.user.email;
    const fromName = fromEntry?.name || "";
    const toEmails = extractAddresses(parsed.to);
    const ccEmails = extractAddresses(parsed.cc);
    const subject = parsed.subject || "(No subject)";
    const textBody = parsed.text || "";
    const htmlBody = typeof parsed.html === "string" ? parsed.html : "";
    const snippet = (
      textBody.trim() ||
      htmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    ).slice(0, 140);

    db.prepare(
      `INSERT INTO messages (
        id, user_id, thread_id, folder, from_email, from_name,
        to_emails, cc_emails, bcc_emails, subject, snippet,
        text_body, html_body, is_read, is_starred, is_answered, imap_uid,
        message_id_header, in_reply_to, raw_storage_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      msgId,
      this.user.id,
      crypto.randomUUID(),
      folderDef.dbFolder,
      fromEmail,
      fromName,
      JSON.stringify(toEmails),
      JSON.stringify(ccEmails),
      subject,
      snippet,
      textBody,
      htmlBody,
      isRead,
      isStarred,
      isAnswered,
      uid,
      parsed.messageId || `<${crypto.randomUUID()}@zinq.local>`,
      parsed.inReplyTo || "",
      rawKey
    );

    if (parsed.attachments?.length) {
      const attStmt = db.prepare(
        `INSERT INTO attachments (id, message_id, filename, content_type, size, content_base64, storage_key)
         VALUES (?, ?, ?, ?, ?, '', ?)`
      );
      for (const att of parsed.attachments) {
        const attId = crypto.randomUUID();
        const attKey = `attachments/${msgId}/${attId}`;
        await blob.put(attKey, att.content, att.contentType || "application/octet-stream");
        attStmt.run(
          attId,
          msgId,
          att.filename || "attachment",
          att.contentType || "application/octet-stream",
          att.size || att.content.length,
          attKey
        );
      }
    }

    addStorageUsage(db, this.user.id, rawBuffer.length);
    notifyMailboxChange(this.user.id, folderDef.dbFolder);

    this.sendLine(`${tag} OK [APPENDUID ${box.uidvalidity} ${uid}] APPEND completed`);
  }

  private async handleUidCommand(tag: string, argStr: string) {
    if (this.state !== "SELECTED") {
      this.sendLine(`${tag} NO Select a mailbox first`);
      return;
    }
    const sp = argStr.indexOf(" ");
    const subCmd = (sp === -1 ? argStr : argStr.slice(0, sp)).toUpperCase();
    const subArgs = sp === -1 ? "" : argStr.slice(sp + 1).trim();

    switch (subCmd) {
      case "FETCH":
        await this.handleFetch(tag, subArgs, true);
        return;
      case "STORE":
        if (this.readOnly) {
          this.sendLine(`${tag} NO Mailbox is read-only`);
          return;
        }
        this.handleStore(tag, subArgs, true);
        return;
      case "SEARCH":
        this.handleSearch(tag, subArgs, true);
        return;
      case "COPY":
        await this.handleCopyOrMove(tag, subArgs, true, false);
        return;
      case "MOVE":
        if (this.readOnly) {
          this.sendLine(`${tag} NO Mailbox is read-only`);
          return;
        }
        await this.handleCopyOrMove(tag, subArgs, true, true);
        return;
      case "EXPUNGE":
        if (this.readOnly) {
          this.sendLine(`${tag} NO Mailbox is read-only`);
          return;
        }
        await this.expungeSelected(true, subArgs);
        this.sendLine(`${tag} OK UID EXPUNGE completed`);
        return;
      default:
        this.sendLine(`${tag} BAD Unknown UID subcommand ${subCmd}`);
    }
  }

  private selectTargetMessages(setExpr: string, byUid: boolean): ImapMessageView[] {
    this.loadSelectedMessages();
    if (byUid) {
      const uids = this.messages.map((m) => m.imap_uid);
      const wanted = parseSequenceSet(setExpr, uids[uids.length - 1] || 0, uids);
      return this.messages.filter((m) => wanted.has(m.imap_uid));
    }
    const wanted = parseSequenceSet(setExpr, this.messages.length);
    return this.messages.filter((m) => wanted.has(m.seq));
  }

  private async handleFetch(tag: string, argStr: string, byUid: boolean) {
    const sp = argStr.indexOf(" ");
    if (sp === -1) {
      this.sendLine(`${tag} BAD Invalid FETCH syntax`);
      return;
    }
    const setExpr = argStr.slice(0, sp).trim();
    const itemsRaw = argStr.slice(sp + 1).trim();
    const targets = this.selectTargetMessages(setExpr, byUid);

    const items = this.parseFetchItems(itemsRaw);
    if (byUid && !items.some((i) => i.toUpperCase() === "UID")) {
      items.unshift("UID");
    }

    const db = getDb();
    const blob = getBlobStorage();

    for (const msg of targets) {
      const parts: string[] = [];
      const literalParts: Array<{ prefix: string; data: Buffer }> = [];
      let markSeen = false;

      const needsRaw = items.some((i) => {
        const u = i.toUpperCase();
        return (
          u === "RFC822" ||
          u === "RFC822.SIZE" ||
          u === "RFC822.HEADER" ||
          u === "RFC822.TEXT" ||
          u.startsWith("BODY[") ||
          u.startsWith("BODY.PEEK[")
        );
      });

      const raw = needsRaw ? await getRawMessageBuffer(db, blob, msg) : Buffer.alloc(0);

      for (const item of items) {
        const upper = item.toUpperCase();
        if (upper === "UID") {
          parts.push(`UID ${msg.imap_uid}`);
        } else if (upper === "FLAGS") {
          parts.push(`FLAGS (${messageFlags(msg).join(" ")})`);
        } else if (upper === "INTERNALDATE") {
          parts.push(`INTERNALDATE ${quoteImapString(formatImapDate(msg.created_at))}`);
        } else if (upper === "RFC822.SIZE") {
          parts.push(`RFC822.SIZE ${raw.length}`);
        } else if (upper === "ENVELOPE") {
          parts.push(`ENVELOPE ${this.buildEnvelope(msg)}`);
        } else if (upper === "BODY" || upper === "BODYSTRUCTURE") {
          parts.push(`${upper} ("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" ${Buffer.byteLength(msg.text_body || "", "utf8")} 1)`);
        } else if (upper === "RFC822") {
          if (!this.readOnly) markSeen = true;
          literalParts.push({ prefix: "RFC822", data: raw });
        } else if (upper === "RFC822.HEADER") {
          const { headers } = splitHeadersAndBody(raw);
          literalParts.push({ prefix: "RFC822.HEADER", data: headers });
        } else if (upper === "RFC822.TEXT") {
          if (!this.readOnly) markSeen = true;
          const { body } = splitHeadersAndBody(raw);
          literalParts.push({ prefix: "RFC822.TEXT", data: body });
        } else if (upper.startsWith("BODY[") || upper.startsWith("BODY.PEEK[")) {
          const isPeek = upper.startsWith("BODY.PEEK[");
          if (!isPeek && !this.readOnly) markSeen = true;
          const { sectionLabel, data } = this.extractBodySection(item, raw);
          literalParts.push({ prefix: sectionLabel, data });
        }
      }

      if (markSeen && !msg.is_read) {
        db.prepare("UPDATE messages SET is_read = 1 WHERE id = ?").run(msg.id);
        msg.is_read = 1;
        if (!items.some((i) => i.toUpperCase() === "FLAGS")) {
          parts.push(`FLAGS (${messageFlags(msg).join(" ")})`);
        }
      }

      // Emit response: simple tokens first, then literal parts
      this.send(`* ${msg.seq} FETCH (`);
      if (parts.length > 0) {
        this.send(parts.join(" "));
      }
      for (let i = 0; i < literalParts.length; i++) {
        const lp = literalParts[i];
        const sep = parts.length > 0 || i > 0 ? " " : "";
        this.send(`${sep}${lp.prefix} {${lp.data.length}}\r\n`);
        this.send(lp.data);
      }
      this.send(")\r\n");
    }

    this.sendLine(`${tag} OK ${byUid ? "UID " : ""}FETCH completed`);
  }

  private parseFetchItems(raw: string): string[] {
    const trimmed = raw.trim();
    const upper = trimmed.toUpperCase();
    if (upper === "ALL") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE"];
    if (upper === "FAST") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE"];
    if (upper === "FULL") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE", "BODY"];

    const inner = trimmed.startsWith("(") && trimmed.endsWith(")")
      ? trimmed.slice(1, -1)
      : trimmed;

    const out: string[] = [];
    let i = 0;
    while (i < inner.length) {
      while (i < inner.length && inner[i] === " ") i++;
      if (i >= inner.length) break;
      const start = i;
      while (i < inner.length && inner[i] !== " ") {
        if (inner[i] === "[") {
          while (i < inner.length && inner[i] !== "]") i++;
          if (i < inner.length) i++;
          // Optional partial <start.len>
          if (inner[i] === "<") {
            while (i < inner.length && inner[i] !== ">") i++;
            if (i < inner.length) i++;
          }
          break;
        }
        i++;
      }
      out.push(inner.slice(start, i));
    }
    return out;
  }

  private extractBodySection(
    item: string,
    raw: Buffer
  ): { sectionLabel: string; data: Buffer } {
    const openIdx = item.indexOf("[");
    const closeIdx = item.indexOf("]", openIdx);
    const section = item.slice(openIdx + 1, closeIdx).trim();
    const partialMatch = item.slice(closeIdx + 1).match(/^<(\d+)\.(\d+)>$/);

    const { headers, body } = splitHeadersAndBody(raw);
    let data: Buffer;
    const secUpper = section.toUpperCase();

    if (secUpper === "") {
      data = raw;
    } else if (secUpper === "HEADER") {
      data = headers;
    } else if (secUpper === "TEXT" || secUpper === "1") {
      data = body;
    } else if (secUpper.startsWith("HEADER.FIELDS.NOT")) {
      const m = section.match(/\(([^)]*)\)/);
      const fields = m ? m[1].split(/\s+/).filter(Boolean) : [];
      data = filterHeaderFields(headers, fields, true);
    } else if (secUpper.startsWith("HEADER.FIELDS")) {
      const m = section.match(/\(([^)]*)\)/);
      const fields = m ? m[1].split(/\s+/).filter(Boolean) : [];
      data = filterHeaderFields(headers, fields, false);
    } else {
      data = raw;
    }

    let label = `BODY[${section}]`;
    if (partialMatch) {
      const offset = Number(partialMatch[1]);
      const length = Number(partialMatch[2]);
      data = data.subarray(offset, offset + length);
      label = `BODY[${section}]<${offset}>`;
    }

    return { sectionLabel: label, data };
  }

  private buildEnvelope(msg: StoredMessageRow): string {
    const date = quoteImapString(formatImapDate(msg.created_at));
    const subject = quoteImapString(msg.subject || "(No subject)");
    const from = `(${formatAddressTuple(msg.from_email, msg.from_name)})`;
    const to = formatAddressList(msg.to_emails);
    const cc = formatAddressList(msg.cc_emails);
    const inReplyTo = msg.in_reply_to ? quoteImapString(msg.in_reply_to) : "NIL";
    const msgId = msg.message_id_header ? quoteImapString(msg.message_id_header) : "NIL";
    return `(${date} ${subject} ${from} ${from} ${from} ${to} ${cc} NIL ${inReplyTo} ${msgId})`;
  }

  private handleStore(tag: string, argStr: string, byUid: boolean) {
    const args = tokenizeImapArgs(argStr);
    if (args.length < 3) {
      this.sendLine(`${tag} BAD Invalid STORE syntax`);
      return;
    }
    const setExpr = args[0];
    const actionRaw = args[1].toUpperCase();
    const silent = actionRaw.endsWith(".SILENT");
    const action = actionRaw.replace(".SILENT", "");
    const flagStr = args[2].replace(/^\(|\)$/g, "");
    const flags = flagStr
      .split(/\s+/)
      .map((f) => f.toLowerCase())
      .filter(Boolean);

    const targets = this.selectTargetMessages(setExpr, byUid);
    const db = getDb();

    for (const msg of targets) {
      let read = msg.is_read;
      let starred = msg.is_starred;
      let deleted = msg.is_deleted;
      let answered = msg.is_answered;

      if (action === "FLAGS") {
        read = flags.includes("\\seen") ? 1 : 0;
        starred = flags.includes("\\flagged") ? 1 : 0;
        deleted = flags.includes("\\deleted") ? 1 : 0;
        answered = flags.includes("\\answered") ? 1 : 0;
      } else if (action === "+FLAGS") {
        if (flags.includes("\\seen")) read = 1;
        if (flags.includes("\\flagged")) starred = 1;
        if (flags.includes("\\deleted")) deleted = 1;
        if (flags.includes("\\answered")) answered = 1;
      } else if (action === "-FLAGS") {
        if (flags.includes("\\seen")) read = 0;
        if (flags.includes("\\flagged")) starred = 0;
        if (flags.includes("\\deleted")) deleted = 0;
        if (flags.includes("\\answered")) answered = 0;
      }

      db.prepare(
        `UPDATE messages SET is_read = ?, is_starred = ?, is_deleted = ?, is_answered = ?
         WHERE id = ?`
      ).run(read, starred, deleted, answered, msg.id);

      msg.is_read = read;
      msg.is_starred = starred;
      msg.is_deleted = deleted;
      msg.is_answered = answered;

      if (!silent) {
        const uidPart = byUid ? ` UID ${msg.imap_uid}` : "";
        this.sendLine(
          `* ${msg.seq} FETCH (FLAGS (${messageFlags(msg).join(" ")})${uidPart})`
        );
      }
    }

    if (this.user && this.selectedFolder) {
      bumpMailboxModseq(db, this.user.id, this.selectedFolder.dbFolder);
    }

    this.sendLine(`${tag} OK ${byUid ? "UID " : ""}STORE completed`);
  }

  private handleSearch(tag: string, argStr: string, byUid: boolean) {
    this.loadSelectedMessages();
    const tokens = tokenizeImapArgs(argStr);
    let idx = 0;
    if (tokens[0]?.toUpperCase() === "CHARSET") {
      idx = 2;
    }
    const criteria = tokens.slice(idx);
    const matching = this.messages.filter((m) => this.matchesSearch(m, criteria));
    const ids = matching.map((m) => (byUid ? m.imap_uid : m.seq));
    this.sendLine(`* SEARCH${ids.length ? " " + ids.join(" ") : ""}`);
    this.sendLine(`${tag} OK ${byUid ? "UID " : ""}SEARCH completed`);
  }

  private matchesSearch(msg: ImapMessageView, tokens: string[]): boolean {
    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i].toUpperCase();
      if (tok === "ALL") {
        i++;
      } else if (tok === "SEEN") {
        if (!msg.is_read) return false;
        i++;
      } else if (tok === "UNSEEN") {
        if (msg.is_read) return false;
        i++;
      } else if (tok === "FLAGGED") {
        if (!msg.is_starred) return false;
        i++;
      } else if (tok === "UNFLAGGED") {
        if (msg.is_starred) return false;
        i++;
      } else if (tok === "DELETED") {
        if (!msg.is_deleted) return false;
        i++;
      } else if (tok === "UNDELETED") {
        if (msg.is_deleted) return false;
        i++;
      } else if (tok === "ANSWERED") {
        if (!msg.is_answered) return false;
        i++;
      } else if (tok === "UNANSWERED") {
        if (msg.is_answered) return false;
        i++;
      } else if (tok === "NEW" || tok === "RECENT") {
        return false;
      } else if (tok === "OLD") {
        i++;
      } else if (tok === "SUBJECT" && i + 1 < tokens.length) {
        if (!msg.subject.toLowerCase().includes(tokens[i + 1].toLowerCase())) {
          return false;
        }
        i += 2;
      } else if (tok === "FROM" && i + 1 < tokens.length) {
        const hay = `${msg.from_name} ${msg.from_email}`.toLowerCase();
        if (!hay.includes(tokens[i + 1].toLowerCase())) return false;
        i += 2;
      } else if (tok === "TO" && i + 1 < tokens.length) {
        if (!msg.to_emails.toLowerCase().includes(tokens[i + 1].toLowerCase())) {
          return false;
        }
        i += 2;
      } else if (tok === "BODY" && i + 1 < tokens.length) {
        const hay = `${msg.text_body} ${msg.html_body}`.toLowerCase();
        if (!hay.includes(tokens[i + 1].toLowerCase())) return false;
        i += 2;
      } else if (tok === "TEXT" && i + 1 < tokens.length) {
        const hay = `${msg.subject} ${msg.from_email} ${msg.to_emails} ${msg.text_body}`.toLowerCase();
        if (!hay.includes(tokens[i + 1].toLowerCase())) return false;
        i += 2;
      } else if (tok === "UID" && i + 1 < tokens.length) {
        const uids = this.messages.map((m) => m.imap_uid);
        const wanted = parseSequenceSet(tokens[i + 1], uids[uids.length - 1] || 0, uids);
        if (!wanted.has(msg.imap_uid)) return false;
        i += 2;
      } else if (tok === "NOT" && i + 1 < tokens.length) {
        const sub = [tokens[i + 1]];
        if (
          ["SUBJECT", "FROM", "TO", "BODY", "TEXT", "UID"].includes(
            tokens[i + 1].toUpperCase()
          ) &&
          i + 2 < tokens.length
        ) {
          sub.push(tokens[i + 2]);
          i += 3;
        } else {
          i += 2;
        }
        if (this.matchesSearch(msg, sub)) return false;
      } else if (/^[\d:,*]+$/.test(tok)) {
        const wanted = parseSequenceSet(tok, this.messages.length);
        if (!wanted.has(msg.seq)) return false;
        i++;
      } else {
        i++;
      }
    }
    return true;
  }

  private async expungeSelected(emitResponses: boolean, uidSubset?: string) {
    if (!this.user || !this.selectedFolder) return;
    this.loadSelectedMessages();
    const db = getDb();
    const blob = getBlobStorage();

    const uidFilter = uidSubset
      ? parseSequenceSet(
          uidSubset,
          this.messages[this.messages.length - 1]?.imap_uid || 0,
          this.messages.map((m) => m.imap_uid)
        )
      : null;

    const toExpunge = this.messages.filter(
      (m) => m.is_deleted === 1 && (!uidFilter || uidFilter.has(m.imap_uid))
    );

    if (toExpunge.length === 0) return;

    let offset = 0;
    for (const msg of toExpunge) {
      const res = await permanentlyDeleteMessage(db, blob, msg.id, this.user.id);
      if (res.deleted && emitResponses) {
        this.sendLine(`* ${msg.seq - offset} EXPUNGE`);
        offset++;
      }
    }

    bumpMailboxModseq(db, this.user.id, this.selectedFolder.dbFolder);
    this.loadSelectedMessages();
  }

  private async handleCopyOrMove(
    tag: string,
    argStr: string,
    byUid: boolean,
    isMove: boolean
  ) {
    const args = tokenizeImapArgs(argStr);
    if (args.length < 2 || !this.user || !this.selectedFolder) {
      this.sendLine(`${tag} BAD Invalid ${isMove ? "MOVE" : "COPY"} syntax`);
      return;
    }
    const destDef = normalizeImapFolder(args[1]);
    if (!destDef) {
      this.sendLine(`${tag} NO [TRYCREATE] Destination mailbox does not exist`);
      return;
    }

    const targets = this.selectTargetMessages(args[0], byUid);
    const db = getDb();
    const destBox = ensureMailbox(db, this.user.id, destDef.dbFolder);
    const srcUids: number[] = [];
    const dstUids: number[] = [];

    if (isMove) {
      let offset = 0;
      for (const msg of targets) {
        const newUid = allocateImapUid(db, this.user.id, destDef.dbFolder);
        srcUids.push(msg.imap_uid);
        dstUids.push(newUid);
        db.prepare(
          "UPDATE messages SET folder = ?, imap_uid = ?, is_deleted = 0 WHERE id = ?"
        ).run(destDef.dbFolder, newUid, msg.id);
        // Moving into/out of Junk in a mail app teaches the spam filter.
        learnFromMove(msg.raw_storage_key, this.selectedFolder.dbFolder, destDef.dbFolder);
        this.sendLine(`* ${msg.seq - offset} EXPUNGE`);
        offset++;
      }
      bumpMailboxModseq(db, this.user.id, this.selectedFolder.dbFolder);
      notifyMailboxChange(this.user.id, destDef.dbFolder);
      this.loadSelectedMessages();
      const copyUid = srcUids.length
        ? `[COPYUID ${destBox.uidvalidity} ${srcUids.join(",")} ${dstUids.join(",")}] `
        : "";
      this.sendLine(`${tag} OK ${copyUid}${byUid ? "UID " : ""}MOVE completed`);
      return;
    }

    for (const msg of targets) {
      const newId = crypto.randomUUID();
      const newUid = allocateImapUid(db, this.user.id, destDef.dbFolder);
      srcUids.push(msg.imap_uid);
      dstUids.push(newUid);

      db.prepare(
        `INSERT INTO messages (
          id, user_id, thread_id, folder, from_email, from_name,
          to_emails, cc_emails, bcc_emails, subject, snippet,
          text_body, html_body, is_read, is_starred, is_deleted, is_answered,
          imap_uid, message_id_header, in_reply_to, raw_storage_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      ).run(
        newId,
        msg.user_id,
        msg.thread_id,
        destDef.dbFolder,
        msg.from_email,
        msg.from_name,
        msg.to_emails,
        msg.cc_emails,
        msg.bcc_emails,
        msg.subject,
        msg.snippet,
        msg.text_body,
        msg.html_body,
        msg.is_read,
        msg.is_starred,
        msg.is_answered,
        newUid,
        msg.message_id_header,
        msg.in_reply_to,
        msg.raw_storage_key
      );
    }

    notifyMailboxChange(this.user.id, destDef.dbFolder);
    const copyUid = srcUids.length
      ? `[COPYUID ${destBox.uidvalidity} ${srcUids.join(",")} ${dstUids.join(",")}] `
      : "";
    this.sendLine(`${tag} OK ${copyUid}${byUid ? "UID " : ""}COPY completed`);
  }

  private startIdle(tag: string) {
    this.idleTag = tag;
    this.sendLine("+ idling");

    if (!this.user || !this.selectedFolder) return;
    const db = getDb();
    const box = ensureMailbox(db, this.user.id, this.selectedFolder.dbFolder);
    this.idleLastModseq = box.highest_modseq;
    this.idleLastCount = this.messages.length;

    const checkUpdates = () => {
      if (!this.idleTag || !this.user || !this.selectedFolder) return;
      const currentBox = ensureMailbox(
        getDb(),
        this.user.id,
        this.selectedFolder.dbFolder
      );
      const msgs = this.loadSelectedMessages();
      if (
        msgs.length !== this.idleLastCount ||
        currentBox.highest_modseq !== this.idleLastModseq
      ) {
        if (msgs.length !== this.idleLastCount) {
          this.sendLine(`* ${msgs.length} EXISTS`);
        }
        this.idleLastCount = msgs.length;
        this.idleLastModseq = currentBox.highest_modseq;
      }
    };

    const eventKey = `mailbox:${this.user.id}:${this.selectedFolder.dbFolder}`;
    this.idleListener = checkUpdates;
    mailEvents.on(eventKey, checkUpdates);
    this.idleTimer = setInterval(
      checkUpdates,
      // Fallback only: new mail wakes IDLE immediately via mailEvents
      // (and Postgres LISTEN/NOTIFY across processes). Polling every 2.5s
      // reloaded the whole folder from the database for every connected app.
      this.options.idlePollMs ?? 30000
    );
  }

  private stopIdle() {
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.idleListener && this.user && this.selectedFolder) {
      mailEvents.off(
        `mailbox:${this.user.id}:${this.selectedFolder.dbFolder}`,
        this.idleListener
      );
      this.idleListener = null;
    }
    this.idleTag = null;
  }
}

export function createImapServer(options: ImapServerOptions = {}): net.Server {
  const maxPerIp = options.maxConnectionsPerIp ?? 30;
  const openPerIp = new Map<string, number>();

  // Caps simultaneous connections per client IP so one host can't exhaust
  // memory/file handles. Entries are removed when they reach zero.
  const accept = (socket: net.Socket, isTls: boolean, clientIp?: string) => {
    const ip = clientIp || socket.remoteAddress || "unknown";
    const open = openPerIp.get(ip) ?? 0;
    if (open >= maxPerIp) {
      socket.end("* BYE Too many connections from your address\r\n");
      socket.destroySoon?.();
      return;
    }
    openPerIp.set(ip, open + 1);
    socket.once("close", () => {
      const n = (openPerIp.get(ip) ?? 1) - 1;
      if (n <= 0) openPerIp.delete(ip);
      else openPerIp.set(ip, n);
    });
    new ImapSession(socket, options, isTls, ip);
  };

  if (options.proxyProtocol) {
    // The relay sends "PROXY ..." first, before any TLS, so the listener is
    // always plain TCP and implicit TLS starts after the header.
    return net.createServer((raw) => {
      raw.on("error", () => {});
      readProxyHeader(raw, (header, rest) => {
        const ip = header.clientIp || raw.remoteAddress || "unknown";
        if (options.secure && options.tls) {
          const tlsSock = new tls.TLSSocket(streamWithPrefix(raw, rest) as unknown as net.Socket, {
            isServer: true,
            key: options.tls.key,
            cert: options.tls.cert,
          });
          tlsSock.on("error", () => tlsSock.destroy());
          tlsSock.once("secure", () => accept(tlsSock, true, ip));
          raw.resume();
          return;
        }
        if (rest.length) raw.unshift(rest);
        accept(raw, false, ip);
        raw.resume();
      });
    });
  }

  if (options.secure && options.tls) {
    return tls.createServer(
      { key: options.tls.key, cert: options.tls.cert },
      (socket) => accept(socket, true)
    );
  }
  return net.createServer((socket) => accept(socket, false));
}
