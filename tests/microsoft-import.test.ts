import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "zinq-m365-"));
process.env.ZINQ_DB_PATH = path.join(tmpRoot, "zinq.db");
process.env.ZINQ_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.ZINQ_JWT_SECRET = "test-secret-for-microsoft-import-0123456789";
process.env.ZINQ_ALLOW_PRIVATE_FETCH = "true";
process.env.MICROSOFT_CLIENT_ID = "client-1";
process.env.MICROSOFT_CLIENT_SECRET = "secret-1";

import { getDb } from "../src/lib/db";
import { isExchangeNonMailFolder, runImapMigration, xoauth2 } from "../src/lib/mail/imap-migrator";
import {
  matchesVerifier,
  microsoftRedirectUri,
  readMicrosoftState,
  redeemMicrosoftCode,
  startMicrosoftSignIn,
} from "../src/lib/mail/microsoft-import";

const MAILBOX = "old@contoso.test";

/** A small stand-in for Exchange Online: token sign-in only, and it can drop, throttle or refuse. */
function fakeExchange(opts: { goodToken: string; dropOnUid?: number; throttleUid?: number; notConnected?: boolean; plusOnFail?: boolean }) {
  const seen = { signIns: 0, selected: [] as string[], passwordTried: false };
  let dropped = false;
  let throttled = false;
  const server = net.createServer((sock) => {
    sock.on("error", () => {});
    sock.write("* OK The Microsoft Exchange IMAP4 service is ready.\r\n");
    let buf = "";
    let pendingFail = "";
    sock.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (pendingFail && line === "") {
          sock.write(`${pendingFail} NO AUTHENTICATE failed.\r\n`);
          pendingFail = "";
          continue;
        }
        const [tag, cmd] = line.split(" ");
        if (cmd === "LOGIN") {
          seen.passwordTried = true;
          sock.write(`${tag} NO LOGIN failed.\r\n`);
        } else if (cmd === "AUTHENTICATE") {
          if (line.split(" ")[3] === xoauth2(MAILBOX, opts.goodToken)) {
            seen.signIns++;
            sock.write(`${tag} OK AUTHENTICATE completed.\r\n`);
          } else if (opts.plusOnFail) {
            pendingFail = tag;
            sock.write("+ eyJzdGF0dXMiOiI0MDEifQ==\r\n");
          } else sock.write(`${tag} NO AUTHENTICATE failed.\r\n`);
        } else if (cmd === "LIST") {
          if (opts.notConnected) sock.write(`${tag} BAD User is authenticated but not connected.\r\n`);
          else
            sock.write(
              `* LIST (\\HasNoChildren) "/" INBOX\r\n* LIST (\\HasNoChildren) "/" Calendar\r\n* LIST (\\HasNoChildren) "/" "Sent Items"\r\n${tag} OK LIST completed.\r\n`
            );
        } else if (cmd === "SELECT") {
          seen.selected.push(line.split('"')[1]);
          sock.write(`${tag} OK [READ-WRITE] SELECT completed.\r\n`);
        } else if (line.includes("UID SEARCH")) {
          const inbox = seen.selected.at(-1) === "INBOX";
          sock.write(`* SEARCH${inbox ? " 1 2 3" : ""}\r\n${tag} OK SEARCH completed.\r\n`);
        } else if (line.includes("UID FETCH")) {
          const uid = Number(line.split(" ")[3]);
          if (uid === opts.dropOnUid && !dropped) {
            dropped = true;
            sock.destroy();
            return;
          }
          if (uid === opts.throttleUid && !throttled) {
            throttled = true;
            sock.write(`${tag} BAD Request is throttled. Suggested Backoff Time: 5 milliseconds\r\n`);
            continue;
          }
          const raw = `From: a@b.test\r\nTo: ${MAILBOX}\r\nSubject: Mail ${uid}\r\nMessage-ID: <m${uid}@${server.listening}.test>\r\n\r\nHello ${uid}\r\n`;
          sock.write(`* ${uid} FETCH (FLAGS (\\Seen) UID ${uid} BODY[] {${raw.length}}\r\n${raw})\r\n${tag} OK FETCH completed.\r\n`);
        } else if (cmd === "LOGOUT") {
          sock.end(`* BYE\r\n${tag} OK LOGOUT completed.\r\n`);
        }
      }
    });
  });
  return { server, seen };
}

function addUserAndJob(id: string, port: number) {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO domains (id, name, dkim_selector, dkim_public_key, dkim_private_key, verified, org_id)
     VALUES ('dom-ms', 'ms.test', 'zinq', '', '', 1, 'org-default')`
  ).run();
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, domain_id, org_id, role, status)
     VALUES (?, ?, 'New', 'x', 'dom-ms', 'org-default', 'owner', 'active')`
  ).run(`u-${id}`, `${id}@ms.test`);
  db.prepare(
    `INSERT INTO migration_jobs (id, org_id, user_id, provider, host, port, secure, username, status)
     VALUES (?, 'org-default', ?, 'm365', '127.0.0.1', ?, 0, ?, 'pending')`
  ).run(id, `u-${id}`, port, MAILBOX);
}

async function run(
  id: string,
  opts: Parameters<typeof fakeExchange>[0],
  getAccessToken: () => Promise<string>
) {
  const fake = fakeExchange(opts);
  await new Promise<void>((r) => fake.server.listen(0, "127.0.0.1", r));
  addUserAndJob(id, (fake.server.address() as net.AddressInfo).port);
  await runImapMigration({ jobId: id, getAccessToken, retryDelays: [5, 5] });
  fake.server.close();
  const job = getDb().prepare("SELECT * FROM migration_jobs WHERE id = ?").get(id) as {
    status: string;
    last_error: string;
    imported_messages: number;
    failed_messages: number;
    total_folders: number;
    cursor_state: string;
  };
  return { job, seen: fake.seen };
}

test("Microsoft 365 import signs in with a token and leaves calendar folders out", async () => {
  const { job, seen } = await run("ok", { goodToken: "tok" }, async () => "tok");
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.imported_messages, 3);
  assert.equal(job.total_folders, 2);
  assert.equal(seen.passwordTried, false);
  assert.deepEqual(seen.selected, ["INBOX", "Sent Items"]);
});

test("a dropped connection is reopened and no message is lost", async () => {
  let asked = 0;
  const { job, seen } = await run("drop", { goodToken: "tok", dropOnUid: 2 }, async () => {
    asked++;
    return "tok";
  });
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.imported_messages, 3);
  assert.equal(job.failed_messages, 0);
  assert.equal(seen.signIns, 2);
  assert.equal(asked, 2);
});

test("a dropped connection that can't be reopened stops at the checkpoint", async () => {
  let asked = 0;
  const { job } = await run("stop", { goodToken: "tok", dropOnUid: 2 }, async () => {
    if (++asked > 1) throw new Error("Sign in with Microsoft again to continue.");
    return "tok";
  });
  assert.equal(job.status, "failed");
  assert.match(job.last_error, /Sign in with Microsoft again/);
  assert.equal(job.failed_messages, 0);
  assert.deepEqual(JSON.parse(job.cursor_state), { INBOX: 1 });
});

test("a throttled request is sent again", async () => {
  const { job } = await run("slow", { goodToken: "tok", throttleUid: 3 }, async () => "tok");
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.imported_messages, 3);
});

test("refused sign-ins and mailboxes without access fail with a clear reason", async () => {
  for (const [id, opts, answer] of [
    ["bad", { goodToken: "other" }, /answer: NO AUTHENTICATE failed/],
    ["badplus", { goodToken: "other", plusOnFail: true }, /answer: NO AUTHENTICATE failed/],
    ["noaccess", { goodToken: "tok", notConnected: true }, /answer: BAD User is authenticated but not connected/],
  ] as const) {
    const { job } = await run(id, opts, async () => "tok");
    assert.equal(job.status, "failed", id);
    assert.match(job.last_error, /Microsoft did not open old@contoso\.test/);
    assert.match(job.last_error, answer);
  }
});

test("only Exchange's own non-mail folders are skipped", () => {
  assert.ok(isExchangeNonMailFolder("Calendar/Birthdays"));
  assert.ok(isExchangeNonMailFolder("Sync Issues"));
  assert.ok(!isExchangeNonMailFolder("Notes from Ana"));
  assert.ok(!isExchangeNonMailFolder("INBOX/Contacts"));
});

test("the sign-in link carries a signed state tied to this browser", async () => {
  const state = {
    adminId: "a", orgId: "o", targetUserId: "t", mailbox: MAILBOX, resumeJobId: "", returnHost: "",
    redirectUri: microsoftRedirectUri("https://mail.example.test"),
  };
  const { url, verifier } = await startMicrosoftSignIn(state);
  const u = new URL(url);
  assert.equal(u.origin, "https://login.microsoftonline.com");
  assert.match(u.searchParams.get("scope")!, /outlook\.office\.com\/IMAP\.AccessAsUser\.All offline_access/);
  const raw = u.searchParams.get("state")!;
  const read = await readMicrosoftState(raw);
  assert.equal(read?.mailbox, MAILBOX);
  assert.ok(matchesVerifier(read!.challenge, verifier));
  assert.ok(!matchesVerifier(read!.challenge, "someone-else"));
  assert.ok(!matchesVerifier(read!.challenge, ""));
  assert.equal(await readMicrosoftState(raw.slice(0, -3) + "abc"), null);
});

test("the token is refreshed shortly before it runs out", async () => {
  const realFetch = globalThis.fetch;
  const grants: string[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = init.body as URLSearchParams;
    grants.push(`${body.get("grant_type")}:${body.get("code") || body.get("refresh_token")}`);
    const n = grants.length;
    return Response.json({ access_token: `at${n}`, refresh_token: `rt${n}`, expires_in: n === 1 ? 60 : 3600 });
  }) as typeof fetch;
  try {
    const get = await redeemMicrosoftCode("code1", "v", "https://x.test/cb");
    assert.equal(await get(), "at2");
    assert.equal(await get(), "at2");
    assert.deepEqual(grants, ["authorization_code:code1", "refresh_token:rt1"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
