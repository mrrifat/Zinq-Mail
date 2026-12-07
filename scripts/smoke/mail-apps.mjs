import net from "node:net";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../package.json", import.meta.url).pathname);
const nodemailer = require("nodemailer");
const out = [];
// SMTP submission (port 2587) with account password
try {
  const t = nodemailer.createTransport({ host: "127.0.0.1", port: 2587, secure: false, ignoreTLS: true, auth: { user: "rokon@zinqmail.com", pass: "Sm0ke-test-pass" } });
  const info = await t.sendMail({ from: "rokon@zinqmail.com", to: "outside@example.net", subject: "Submission smoke", text: "via mail app" });
  out.push(["submission send", true, info.response]);
} catch (e) { out.push(["submission send", false, e.message]); }
// IMAP login + select + fetch
const imap = await new Promise((resolve) => {
  const s = net.connect(2143, "127.0.0.1"); let log = ""; let step = 0;
  const cmds = ['a1 LOGIN "rokon@zinqmail.com" "Sm0ke-test-pass"', "a2 LIST \"\" \"*\"", "a3 SELECT INBOX", "a4 FETCH 1:3 (FLAGS ENVELOPE)", "a5 LOGOUT"];
  s.on("data", (d) => { log += d.toString(); const tag = step === 0 ? "* OK" : `a${step} `; if (log.split("\r\n").some(l => l.startsWith(tag)) && step < cmds.length) { s.write(cmds[step] + "\r\n"); step++; } });
  s.on("close", () => resolve(log)); setTimeout(() => { s.destroy(); resolve(log + "[timeout]"); }, 10000);
});
const lines = imap.split("\r\n");
for (const t of ["a1", "a2", "a3", "a4"]) { const l = lines.find(x => x.startsWith(t + " ")) || "(no reply)"; out.push(["imap " + t, /^a\d OK/.test(l), l.slice(0, 160)]); }
out.push(["imap inbox count", /\* \d+ EXISTS/.test(imap), (imap.match(/\* (\d+) EXISTS/) || [])[0] || "none"]);
for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
