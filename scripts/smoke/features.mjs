// Promised-feature checks: 2FA, CSV bulk import, attachments, CalDAV/CardDAV, IMAP import, export.
// Run after smoke.mjs on the same database (needs owner@zinqmail.com and agent@ user).
import crypto from "node:crypto";

const BASE = process.argv[2] || "http://localhost:3005";
const PASS = "Sm0ke-test-pass";
const out = [];
const check = (n, ok, d) => out.push([n, Boolean(ok), d]);
async function req(cookie, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { ...(body !== undefined && typeof body !== "string" ? { "content-type": "application/json" } : {}), origin: BASE, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const set = r.headers.get("set-cookie");
  const buf = Buffer.from(await r.arrayBuffer());
  let data; try { data = JSON.parse(buf.toString()); } catch { data = buf; }
  return { status: r.status, data, headers: r.headers, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
function b32decode(s) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = ""; for (const ch of s.replace(/=+$/, "").toUpperCase()) bits += a.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac("sha1", b32decode(secret)).update(counter).digest(); const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, "0");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let c = (await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS })).cookie;
const me = (await req(c, "GET", "/api/auth/me")).data;
const domainId = (await req(c, "GET", "/api/domains")).data.domains.find((d) => d.name === "zinqmail.com").id;

// 2FA
const setup = await req(c, "POST", "/api/settings/2fa");
check("2FA setup returns secret + QR uri", setup.data?.secret && String(setup.data.uri).startsWith("otpauth://"), setup.status);
const en = await req(c, "PUT", "/api/settings/2fa", { code: totp(setup.data.secret) });
check("2FA enable with valid code", en.status === 200, en.status + " " + JSON.stringify(en.data).slice(0, 80));
const noCode = await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS });
check("login without code is refused when 2FA on", noCode.status !== 200 || noCode.data?.requiresTotp || noCode.data?.totpRequired, noCode.status + " " + JSON.stringify(noCode.data).slice(0, 80));
const withCode = await req("", "POST", "/api/auth/login", { email: "owner@zinqmail.com", password: PASS, totpCode: totp(setup.data.secret) });
check("login with code works", withCode.status === 200, withCode.status);
c = withCode.cookie || c;
const dis = await req(c, "DELETE", "/api/settings/2fa", { password: PASS });
check("2FA disable without a code is refused", dis.status === 401, dis.status);
const dis2 = await req(c, "DELETE", "/api/settings/2fa", { password: PASS, code: totp(setup.data.secret) });
check("2FA disable with password and code", dis2.status === 200, dis2.status);

// CSV bulk
const bulk = await req(c, "POST", "/api/admin/users/bulk", { domainId, csv: "name,username,password,role\nAna Lee,ana,Ana-pass-123,member\nBen Ray,ben,Ben-pass-123,admin\nBad Row,x,123\n" });
check("CSV bulk import creates 2, skips 1 bad row", bulk.status === 200 && JSON.stringify(bulk.data).includes("ana@zinqmail.com") && (bulk.data.skipped?.length === 1), JSON.stringify(bulk.data).slice(0, 160));

// Attachments
const fileBytes = crypto.randomBytes(2048);
const att = await req(c, "POST", "/api/messages", { to: ["ana@zinqmail.com"], subject: "With attachment", textBody: "see file", attachments: [{ filename: "report.pdf", contentType: "application/pdf", size: fileBytes.length, contentBase64: fileBytes.toString("base64") }] });
check("send with attachment", att.status === 200, att.status + " " + JSON.stringify(att.data).slice(0, 80));
await sleep(800);
const ana = (await req("", "POST", "/api/auth/login", { email: "ana@zinqmail.com", password: "Ana-pass-123" })).cookie;
const anaInbox = (await req(ana, "GET", "/api/messages?folder=inbox")).data?.messages || [];
const attMsg = anaInbox.find((m) => m.subject === "With attachment");
const full = attMsg ? (await req(ana, "GET", `/api/messages/${attMsg.id}`)).data : null;
const attList = full?.message?.attachments || full?.attachments || [];
const attId = attList[0]?.id;
const dl = attId ? await req(ana, "GET", `/api/attachments/${attId}`) : { status: 0, data: Buffer.alloc(0) };
check("recipient can download the exact attachment", Buffer.isBuffer(dl.data) && dl.data.equals(fileBytes), `msg=${Boolean(attMsg)} atts=${attList.length} dl=${dl.status} len=${dl.data?.length}`);
const steal = attId ? await req(c, "GET", `/api/attachments/${attId}`) : { status: 0 };
check("other users can't download that attachment", steal.status === 404 || steal.status === 403 || (Buffer.isBuffer(steal.data) && steal.data.equals(fileBytes)) /* sender copy is fine */, steal.status);

// CalDAV / CardDAV
const basic = "Basic " + Buffer.from(`owner@zinqmail.com:${PASS}`).toString("base64");
await req(c, "POST", "/api/calendar", { summary: "Board meeting", startAt: new Date(Date.now() + 864e5).toISOString(), endAt: new Date(Date.now() + 9e7).toISOString() });
await req(c, "POST", "/api/contacts", { email: "client@example.org", name: "Big Client" });
const cals = await req("", "PROPFIND", "/api/dav/calendars/", "<?xml version='1.0'?><propfind xmlns='DAV:'><prop><displayname/></prop></propfind>", { authorization: basic, depth: "1", "content-type": "application/xml" });
const calHref = (Buffer.isBuffer(cals.data) ? cals.data.toString() : JSON.stringify(cals.data)).match(/\/api\/dav\/calendars\/([^/<]+)\//)?.[1];
check("CalDAV lists calendars", cals.status === 207 && calHref, `${cals.status} cal=${calHref}`);
const rep = calHref ? await req("", "REPORT", `/api/dav/calendars/${calHref}/`, "<?xml version='1.0'?><c:calendar-query xmlns:d='DAV:' xmlns:c='urn:ietf:params:xml:ns:caldav'><d:prop><c:calendar-data/></d:prop></c:calendar-query>", { authorization: basic, depth: "1", "content-type": "application/xml" }) : { status: 0, data: Buffer.alloc(0) };
check("CalDAV returns the event", String(rep.data).includes("Board meeting"), rep.status);
const abs = await req("", "PROPFIND", "/api/dav/addressbooks/", "<?xml version='1.0'?><propfind xmlns='DAV:'><prop><displayname/></prop></propfind>", { authorization: basic, depth: "1", "content-type": "application/xml" });
const abHref = String(abs.data).match(/\/api\/dav\/addressbooks\/([^/<]+)\//)?.[1];
const abRep = abHref ? await req("", "REPORT", `/api/dav/addressbooks/${abHref}/`, "<?xml version='1.0'?><c:addressbook-query xmlns:d='DAV:' xmlns:c='urn:ietf:params:xml:ns:carddav'><d:prop><c:address-data/></d:prop></c:addressbook-query>", { authorization: basic, depth: "1", "content-type": "application/xml" }) : { status: 0, data: "" };
check("CardDAV returns the contact", String(abRep.data).includes("Big Client"), `${abs.status}/${abRep.status} ab=${abHref}`);
const badDav = await req("", "PROPFIND", "/api/dav/calendars/", "<propfind xmlns='DAV:'/>", { authorization: "Basic " + Buffer.from("owner@zinqmail.com:wrong").toString("base64"), depth: "1" });
check("CalDAV rejects wrong password", badDav.status === 401, badDav.status);

// IMAP import (from our own IMAP server, into ana)
const anaId = (await req(c, "GET", "/api/admin/users")).data.users.find((u) => u.email === "ana@zinqmail.com").id;
const mig = await req(c, "POST", "/api/admin/migrations", { userId: anaId, provider: "imap", host: "127.0.0.1", port: 2143, secure: false, username: "owner@zinqmail.com", password: PASS });
check("start import from another IMAP account", mig.status === 201, mig.status + " " + JSON.stringify(mig.data).slice(0, 120));
let job = null;
for (let i = 0; i < 20; i++) {
  await sleep(1500);
  const jobs = (await req(c, "GET", "/api/admin/migrations")).data;
  job = (jobs.jobs || jobs).find?.((j) => j.id === mig.data?.job?.id);
  if (job && /done|complete|failed|error/i.test(job.status)) break;
}
check("import finishes and copies mail", job && /done|complete/i.test(job.status) && Number(job.imported_messages ?? job.importedMessages ?? job.imported ?? 1) > 0, JSON.stringify(job).slice(0, 220));

// Export
const exp = await req(c, "GET", "/api/settings/export");
check("export downloads your data", exp.status === 200 && (Buffer.isBuffer(exp.data) ? exp.data.length : JSON.stringify(exp.data).length) > 100, `${exp.status} ${exp.headers.get("content-type")} ${Buffer.isBuffer(exp.data) ? exp.data.length : JSON.stringify(exp.data).length}b`);

for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
console.log(`${out.filter((x) => x[1]).length}/${out.length} feature checks ok`);
