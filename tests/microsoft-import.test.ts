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
import { runImapMigration } from "../src/lib/mail/imap-migrator";
import { markInterruptedImports } from "../src/lib/mail/interrupted-imports";
import {
  matchesVerifier,
  microsoftRedirectUri,
  readMicrosoftState,
  redeemMicrosoftCode,
  startMicrosoftSignIn,
} from "../src/lib/mail/microsoft-import";
import { runMicrosoftMigration } from "../src/lib/mail/microsoft-migrator";

const MAILBOX = "old@contoso.test";

function addUserAndJob(id: string, provider: string, port: number, cursor = "{}") {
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
    `INSERT INTO migration_jobs (id, org_id, user_id, provider, host, port, secure, username, status, cursor_state)
     VALUES (?, 'org-default', ?, ?, '127.0.0.1', ?, 0, ?, 'pending', ?)`
  ).run(id, `u-${id}`, provider, port, MAILBOX, cursor);
}

function readJob(id: string) {
  return getDb().prepare("SELECT * FROM migration_jobs WHERE id = ?").get(id) as {
    status: string;
    last_error: string;
    imported_messages: number;
    skipped_messages: number;
    failed_messages: number;
    total_folders: number;
    total_messages: number;
    cursor_state: string;
  };
}

function copied(id: string) {
  return (
    getDb()
      .prepare("SELECT subject, folder, is_read, is_starred FROM messages WHERE user_id = ? ORDER BY subject")
      .all(`u-${id}`) as { subject: string; folder: string; is_read: number; is_starred: number }[]
  ).map((m) => `${m.subject}:${m.folder}:${m.is_read}${m.is_starred}`);
}

/** Which labels each copied mail has. */
function labelled(id: string) {
  return (
    getDb()
      .prepare(
        `SELECT m.subject, l.name FROM messages m JOIN message_labels ml ON ml.message_id = m.id
         JOIN labels l ON l.id = ml.label_id WHERE m.user_id = ? ORDER BY m.subject, l.name`
      )
      .all(`u-${id}`) as { subject: string; name: string }[]
  ).map((m) => `${m.subject}:${m.name}`);
}

/* ---------- Microsoft Graph ---------- */

const FOLDERS: Record<string, { name?: string; title?: string; parent?: string; mails: string[] }> = {
  "f-in": { name: "inbox", mails: ["a1", "a2", "a3"] },
  "f-sent": { name: "sentitems", mails: ["b1"] },
  "f-bin": { name: "deleteditems", mails: [] },
  "f-old": { parent: "f-bin", title: "Old", mails: ["c1"] },
  "f-proj": { parent: "f-in", title: "Projects", mails: ["d1"] },
  "f-out": { name: "outbox", mails: ["x1"] },
};
// a2 and a3 arrived in the same second.
const TIMES: Record<string, string> = { a1: "2026-01-01T10:00:00Z", a2: "2026-01-02T10:00:00Z", a3: "2026-01-02T10:00:00Z" };

/** Stand-in for Graph. `hook` can answer a request itself, to fake trouble. */
async function withGraph(
  opts: { base?: string; me?: object; hook?: (path: string, token: string) => Response | undefined },
  fn: (seen: string[]) => Promise<void>
) {
  const base = opts.base ?? "/me";
  const seen: string[] = [];
  const realFetch = globalThis.fetch;
  const fail = (status: number, code: string, headers = {}) => Response.json({ error: { code } }, { status, headers });
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const p = decodeURIComponent(url.pathname.replace("/v1.0", ""));
    const token = new Headers(init.headers).get("authorization")!.replace("Bearer ", "");
    seen.push(p);
    assert.equal(url.origin, "https://graph.microsoft.com");
    assert.equal(init.method ?? "GET", "GET");
    const early = opts.hook?.(p, token);
    if (early) return early;
    if (p === "/me") return Response.json(opts.me ?? { mail: "Old@Contoso.test", userPrincipalName: "x@y.test" });
    if (!p.startsWith(`${base}/`)) return fail(403, "ErrorAccessDenied");
    const rest = p.slice(base.length + 1).split("/");
    const row = (id: string) => ({
      id,
      displayName: FOLDERS[id].title ?? FOLDERS[id].name,
      childFolderCount: Object.values(FOLDERS).filter((f) => f.parent === id).length,
      totalItemCount: FOLDERS[id].mails.length,
    });
    if (rest[0] === "messages") {
      const id = rest[1];
      return new Response(`From: a@b.test\r\nTo: ${MAILBOX}\r\nSubject: ${id}\r\nMessage-ID: <${id}@g.test>\r\n\r\nHello\r\n`);
    }
    if (rest.length === 1) {
      return Response.json({ value: Object.keys(FOLDERS).filter((id) => !FOLDERS[id].parent).map(row) });
    }
    if (rest.length === 2) {
      const hit = Object.keys(FOLDERS).find((id) => FOLDERS[id].name === rest[1]);
      return hit ? Response.json({ id: hit }) : fail(404, "ErrorItemNotFound");
    }
    if (rest[2] === "childFolders") {
      return Response.json({ value: Object.keys(FOLDERS).filter((id) => FOLDERS[id].parent === rest[1]).map(row) });
    }
    // Messages, two to a page, honouring the "from this time on" filter.
    const from = url.searchParams.get("$filter")?.replace("receivedDateTime ge ", "") ?? "";
    const all = FOLDERS[rest[1]].mails
      .map((id) => ({
        id,
        receivedDateTime: TIMES[id] ?? "2026-01-05T10:00:00Z",
        isRead: id !== "a1",
        flag: { flagStatus: id === "a3" ? "flagged" : "notFlagged" },
      }))
      .filter((m) => m.receivedDateTime >= from);
    const skip = Number(url.searchParams.get("$skip") || 0);
    url.searchParams.set("$skip", String(skip + 2));
    return Response.json({
      value: all.slice(skip, skip + 2),
      ...(all.length > skip + 2 ? { "@odata.nextLink": url.toString() } : {}),
    });
  }) as typeof fetch;
  try {
    await fn(seen);
  } finally {
    globalThis.fetch = realFetch;
  }
}

const ALL_COPIED = ["a1:inbox:00", "a2:inbox:10", "a3:inbox:11", "b1:sent:10", "c1:trash:10", "d1:archive:10"];
const goodToken = async () => "tok";
const graphRun = (id: string, getAccessToken: (renew?: boolean) => Promise<string> = goodToken) =>
  runMicrosoftMigration({ jobId: id, getAccessToken, retryDelays: [1, 1] });

test("Microsoft import copies every folder to the right place, without the outbox", async () => {
  addUserAndJob("g-ok", "m365", 443);
  await withGraph({}, () => graphRun("g-ok"));
  const job = readJob("g-ok");
  assert.equal(job.status, "completed", job.last_error);
  assert.deepEqual(copied("g-ok"), ALL_COPIED);
  assert.equal(job.total_messages, 6);
  assert.equal(job.total_folders, 5);
  assert.deepEqual(labelled("g-ok"), ["d1:Projects"]);
});

test("an admin's sign-in reads the other mailbox, not their own", async () => {
  addUserAndJob("g-adm", "m365", 443, JSON.stringify({ shared: true, folders: {} }));
  await withGraph({ base: `/users/${MAILBOX}` }, async (seen) => {
    await graphRun("g-adm");
    assert.ok(!seen.some((p) => p.startsWith("/me")));
  });
  assert.equal(readJob("g-adm").status, "completed", readJob("g-adm").last_error);
  assert.deepEqual(copied("g-adm"), ALL_COPIED);
});

test("signing in with the wrong account copies nothing", async () => {
  addUserAndJob("g-who", "m365", 443);
  await withGraph({ me: { mail: "boss@contoso.test" } }, () => graphRun("g-who"));
  assert.equal(readJob("g-who").status, "failed");
  assert.match(readJob("g-who").last_error, /signed in to Microsoft as boss@contoso\.test, but this import is for old@contoso\.test/);
  assert.deepEqual(copied("g-who"), []);
});

test("an admin without access gets a clear reason", async () => {
  addUserAndJob("g-no", "m365", 443, JSON.stringify({ shared: true, folders: {} }));
  await withGraph({ base: "/users/someone-else" }, () => graphRun("g-no"));
  assert.match(readJob("g-no").last_error, /has full access to this mailbox\. Microsoft answered: ErrorAccessDenied \(403\)/);
});

test("a personal account that doesn't know proxyAddresses still works", async () => {
  addUserAndJob("g-msa", "m365", 443);
  let first = true;
  await withGraph(
    { hook: (p) => (p === "/me" && first ? ((first = false), Response.json({ error: { code: "BadRequest" } }, { status: 400 })) : undefined) },
    () => graphRun("g-msa")
  );
  assert.equal(readJob("g-msa").status, "completed", readJob("g-msa").last_error);
});

test("slow-downs, server errors, lost connections and an expired token are retried", async () => {
  addUserAndJob("g-retry", "m365", 443);
  const trouble: Record<string, () => Response> = {
    "/me/messages/a1/$value": () => Response.json({ error: { code: "TooManyRequests" } }, { status: 429 }),
    "/me/messages/a2/$value": () => Response.json({}, { status: 503 }),
    "/me/messages/b1/$value": () => {
      throw new TypeError("fetch failed");
    },
  };
  let expired = false;
  await withGraph(
    {
      hook: (p, token) => {
        if (p === "/me/messages/c1/$value") expired = true;
        if (expired && token !== "new") return Response.json({ error: { code: "InvalidAuthenticationToken" } }, { status: 401 });
        const once = trouble[p];
        delete trouble[p];
        return once?.();
      },
    },
    () => {
      let token = "tok";
      return graphRun("g-retry", async (renew) => (renew ? (token = "new") : token));
    }
  );
  const job = readJob("g-retry");
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.failed_messages, 0);
  assert.deepEqual(copied("g-retry"), ALL_COPIED);
});

test("an import that stops goes on from its checkpoint, also between two mails of the same second", async () => {
  addUserAndJob("g-stop", "m365", 443);
  await withGraph(
    { hook: (p) => (p === "/me/messages/a3/$value" ? Response.json({}, { status: 503 }) : undefined) },
    () => graphRun("g-stop")
  );
  assert.equal(readJob("g-stop").status, "failed");
  assert.equal(readJob("g-stop").imported_messages, 2);
  await withGraph({}, async (seen) => {
    await graphRun("g-stop");
    assert.ok(!seen.includes("/me/messages/a1/$value"));
    assert.ok(!seen.includes("/me/messages/a2/$value"));
  });
  const job = readJob("g-stop");
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.imported_messages, 6);
  assert.equal(job.total_messages, 6);
  assert.deepEqual(copied("g-stop"), ALL_COPIED);
});

test("an import cut off by a restart can be continued; a live one is left alone", async () => {
  addUserAndJob("g-restart", "m365", 443);
  addUserAndJob("g-live", "m365", 443);
  addUserAndJob("g-paused", "m365", 443);
  const set = getDb().prepare("UPDATE migration_jobs SET status = ?, updated_at = ?, cursor_state = ? WHERE id = ?");
  const cursor = JSON.stringify({ shared: false, folders: { "f-in": { after: TIMES.a1, ids: ["a1"] } } });
  set.run("running", "2026-01-01 09:59:59", cursor, "g-restart");
  set.run("running", "2026-01-01 10:00:00", "{}", "g-live");
  set.run("paused", "2026-01-01 09:00:00", "{}", "g-paused");

  const start = new Date("2026-01-01T10:00:00.700Z");
  markInterruptedImports("org-other", start);
  assert.equal(readJob("g-restart").status, "running");
  markInterruptedImports("org-default", start);
  assert.equal(readJob("g-restart").status, "failed");
  assert.match(readJob("g-restart").last_error, /server restarted/);
  assert.equal(readJob("g-live").status, "running");
  assert.equal(readJob("g-paused").status, "paused");

  await withGraph({}, async (seen) => {
    await graphRun("g-restart");
    assert.ok(!seen.includes("/me/messages/a1/$value"));
  });
  assert.equal(readJob("g-restart").status, "completed");
  assert.equal(readJob("g-restart").last_error, "");
  assert.equal(copied("g-restart").length, 5);
});

test("a job started by this process is never seen as interrupted", () => {
  addUserAndJob("g-fresh", "m365", 443);
  markInterruptedImports("org-default");
  assert.equal(readJob("g-fresh").status, "pending");
});

test("a mail deleted at Microsoft during the import is passed over", async () => {
  addUserAndJob("g-gone", "m365", 443);
  await withGraph(
    { hook: (p) => (p === "/me/messages/a2/$value" ? Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 }) : undefined) },
    () => graphRun("g-gone")
  );
  const job = readJob("g-gone");
  assert.equal(job.status, "completed", job.last_error);
  assert.deepEqual([job.imported_messages, job.skipped_messages], [5, 1]);
});

test("pausing stops the import", async () => {
  addUserAndJob("g-pause", "m365", 443);
  await withGraph(
    {
      hook: (p) => {
        if (p === "/me/messages/a1/$value") getDb().prepare("UPDATE migration_jobs SET status = 'paused' WHERE id = 'g-pause'").run();
        return undefined;
      },
    },
    () => graphRun("g-pause")
  );
  assert.equal(readJob("g-pause").status, "paused");
  assert.equal(readJob("g-pause").imported_messages, 1);
});

/* ---------- Other providers, over IMAP ---------- */

const FILED = '* LIST () "/" Clients\r\n* LIST () "/" "Clients/B&APw-ro"\r\n';

/** A small IMAP server that can drop the connection, ask to slow down or refuse the sign-in. */
function fakeImap(opts: { filed?: boolean; dropOnUid?: number; throttleUid?: number; refuseAfter?: number }) {
  const seen = { signIns: 0 };
  let dropped = false;
  let throttled = false;
  let selected = "";
  const server = net.createServer((sock) => {
    sock.on("error", () => {});
    sock.write("* OK ready\r\n");
    let buf = "";
    sock.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const [tag, cmd] = line.split(" ");
        if (cmd === "LOGIN") {
          seen.signIns++;
          sock.write(`${tag} ${seen.signIns > (opts.refuseAfter ?? 99) ? "NO LOGIN failed" : "OK LOGIN completed"}.\r\n`);
        } else if (cmd === "LIST") {
          sock.write(`* LIST () "/" INBOX\r\n* LIST () "/" "Sent Items"\r\n${opts.filed ? FILED : ""}${tag} OK LIST completed.\r\n`);
        } else if (cmd === "SELECT") {
          selected = line.split('"')[1];
          sock.write(`${tag} OK SELECT completed.\r\n`);
        } else if (line.includes("UID SEARCH")) {
          sock.write(`* SEARCH${selected === "INBOX" ? " 1 2 3" : selected.startsWith("Clients") ? " 7" : ""}\r\n${tag} OK SEARCH completed.\r\n`);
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
          const raw = `From: a@b.test\r\nTo: ${MAILBOX}\r\nSubject: Mail ${uid}\r\nMessage-ID: <m${uid}@imap.test>\r\n\r\nHello ${uid}\r\n`;
          sock.write(`* ${uid} FETCH (FLAGS (\\Seen) UID ${uid} BODY[] {${raw.length}}\r\n${raw})\r\n${tag} OK FETCH completed.\r\n`);
        } else if (cmd === "LOGOUT") {
          sock.end(`* BYE\r\n${tag} OK LOGOUT completed.\r\n`);
        }
      }
    });
  });
  return { server, seen };
}

async function imapRun(id: string, opts: Parameters<typeof fakeImap>[0]) {
  const fake = fakeImap(opts);
  await new Promise<void>((r) => fake.server.listen(0, "127.0.0.1", r));
  addUserAndJob(id, "cpanel", (fake.server.address() as net.AddressInfo).port);
  await runImapMigration({ jobId: id, password: "pw", retryDelays: [5, 5] });
  fake.server.close();
  return { job: readJob(id), seen: fake.seen };
}

test("IMAP: a dropped connection is reopened and no message is lost", async () => {
  const { job, seen } = await imapRun("i-drop", { dropOnUid: 2 });
  assert.equal(job.status, "completed", job.last_error);
  assert.deepEqual([job.imported_messages, job.failed_messages], [3, 0]);
  assert.equal(seen.signIns, 2);
});

test("IMAP: a dropped connection that can't be reopened stops at the checkpoint", async () => {
  const { job } = await imapRun("i-stop", { dropOnUid: 2, refuseAfter: 1 });
  assert.equal(job.status, "failed");
  assert.match(job.last_error, /LOGIN failed/);
  assert.equal(job.failed_messages, 0);
  assert.deepEqual(JSON.parse(job.cursor_state), { INBOX: 1 });
});

test("IMAP: a continued import counts every message once", async () => {
  await imapRun("i-again", { dropOnUid: 2, refuseAfter: 1 });
  const fake = fakeImap({});
  await new Promise<void>((r) => fake.server.listen(0, "127.0.0.1", r));
  getDb()
    .prepare("UPDATE migration_jobs SET port = ? WHERE id = 'i-again'")
    .run((fake.server.address() as net.AddressInfo).port);
  await runImapMigration({ jobId: "i-again", password: "pw", retryDelays: [5] });
  fake.server.close();
  const job = readJob("i-again");
  assert.equal(job.status, "completed", job.last_error);
  assert.deepEqual([job.imported_messages, job.total_messages], [3, 3]);
});

test("IMAP: a throttled request is sent again", async () => {
  const { job } = await imapRun("i-slow", { throttleUid: 3 });
  assert.equal(job.status, "completed", job.last_error);
  assert.equal(job.imported_messages, 3);
});

test("IMAP: folder names are kept as labels, and mail in two folders is copied once with both", async () => {
  const { job } = await imapRun("i-filed", { filed: true });
  assert.equal(job.status, "completed", job.last_error);
  assert.deepEqual([job.imported_messages, job.skipped_messages], [4, 1]);
  assert.deepEqual(copied("i-filed").at(-1), "Mail 7:archive:10");
  assert.deepEqual(labelled("i-filed"), ["Mail 7:Clients", "Mail 7:Clients/Büro"]);
});

/* ---------- Microsoft sign-in ---------- */

test("the sign-in link carries a signed state tied to this browser", async () => {
  const state = {
    adminId: "a", orgId: "o", targetUserId: "t", mailbox: MAILBOX, resumeJobId: "", shared: false, returnHost: "",
    redirectUri: microsoftRedirectUri("https://mail.example.test"),
  };
  const { url, verifier } = await startMicrosoftSignIn(state);
  const u = new URL(url);
  assert.equal(u.origin, "https://login.microsoftonline.com");
  assert.equal(
    u.searchParams.get("scope"),
    "https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read offline_access"
  );
  const admin = new URL((await startMicrosoftSignIn({ ...state, shared: true })).url);
  assert.match(admin.searchParams.get("scope")!, /Mail\.Read\.Shared /);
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
    const get = await redeemMicrosoftCode("code1", "v", "https://x.test/cb", false);
    assert.equal(await get(), "at2");
    assert.equal(await get(), "at2");
    assert.deepEqual(grants, ["authorization_code:code1", "refresh_token:rt1"]);
    assert.equal(await get(true), "at3");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
